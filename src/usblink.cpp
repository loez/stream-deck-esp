// Ver include/usblink.h. Quadro = A5 5A | tipo | id (u16) | tamanho (u32) | xor dos 9 primeiros bytes | payload (tudo little-endian).
#include "usblink.h"
#include "freertos/semphr.h"
#include "hal/usb_serial_jtag_ll.h"

#include "usbrx.h"
#include "freertos/queue.h"
#define HDR_LEN UsbRx::HDR_LEN

// ---- comandos de depuração (linhas completas, ver usbrx.h), do rx task para o loop() ----
static QueueHandle_t g_cmdQ;
bool usbCmd(UsbCmd *c) { return g_cmdQ && xQueueReceive(g_cmdQ, c, 0) == pdTRUE; }

static volatile uint32_t g_alive = 0;   // millis da última prova de vida do servidor (HELLO/RES)
static volatile uint32_t g_resAt = 0;   // millis do último byte da resposta esperada (0 = ainda não começou)
bool usbActive() { uint32_t a = g_alive; return a && millis() - a < 5000; }

// ---- envio: um Serial.write por quadro (o HWCDC segura um mutex durante a chamada: não se mistura com os logs de outras tasks) ----
static void sendFrame(uint8_t type, uint16_t id, const uint8_t *payload, size_t len) {
  uint8_t buf[HDR_LEN + 320]; if (len > 320) return;
  buf[0] = 0xA5; buf[1] = 0x5A; buf[2] = type; buf[3] = id & 255; buf[4] = id >> 8; buf[5] = len & 255; buf[6] = (len >> 8) & 255; buf[7] = 0; buf[8] = 0;
  uint8_t x = 0; for (int i = 0; i < 9; i++) x ^= buf[i]; buf[9] = x;
  if (len) memcpy(buf + HDR_LEN, payload, len);
  Serial.write(buf, HDR_LEN + len);
}

// ---- pedido em andamento (um de cada vez) ----
static struct { volatile bool active; uint16_t id; uint8_t *hdr; size_t hdrLen; uint8_t *dst; size_t cap; uint8_t st[2]; volatile uint32_t body; volatile int status; } g_pend;
static SemaphoreHandle_t g_reqMux, g_doneSem; static uint16_t g_nextId = 1;

int usbRequest(uint8_t method, const char *path, uint8_t *hdr, size_t hdrLen, uint8_t *dst, size_t cap, size_t *bodyLen, uint32_t timeoutMs) {
  *bodyLen = 0; size_t pl = strlen(path); if (pl > 300) return -1;
  if (xSemaphoreTake(g_reqMux, pdMS_TO_TICKS(timeoutMs + 2000)) != pdTRUE) return -1;
  uint16_t id = g_nextId++; if (!id) id = g_nextId++;
  xSemaphoreTake(g_doneSem, 0);
  g_pend.id = id; g_pend.hdr = hdr; g_pend.hdrLen = hdrLen; g_pend.dst = dst; g_pend.cap = cap; g_pend.body = 0; g_pend.status = -1; g_pend.active = true;
  uint8_t p[1 + 301]; p[0] = method; memcpy(p + 1, path, pl);
  const uint32_t t0 = millis(); g_resAt = 0;
  sendFrame(T_REQ, id, p, 1 + pl);
  bool done = false;
  while (!done) {
    if (xSemaphoreTake(g_doneSem, pdMS_TO_TICKS(100)) == pdTRUE) { done = true; break; }
    // o HELLO chega a cada 1 s e não conta: se o pedido ou a resposta se perder no cabo, só ele continua chegando
    const uint32_t at = g_resAt;
    // com sinal: "| 1" (0 = não começou) pode deixar at 1 ms à frente de millis(), e sem sinal isso virava "parado há 49 dias" e cortava respostas grandes
    const bool late = at ? (int32_t)(millis() - at) > (int32_t)timeoutMs : millis() - t0 > (method == 2 ? (uint32_t)16000 : timeoutMs + 3000);   // antes de começar: um toque (POST) pode demorar (a ação roda antes da resposta, até 15 s)
    if (late || !usbActive()) break;   // a resposta não veio/parou, ou o servidor sumiu
  }
  g_pend.active = false;
  int code = done ? g_pend.status : -1; *bodyLen = g_pend.body;
  xSemaphoreGive(g_reqMux); return code;
}

// ---- leitura (única task que lê a serial) ----
static bool matched = false;
static uint32_t g_pendLen = 0;
static const char *NAME = "streamdeck-esp";

static void frameData(const uint8_t *p, size_t n, uint32_t off) {   // n bytes do payload a partir do deslocamento off
  if (!matched) return;
  g_alive = millis(); g_resAt = millis() | 1;
  while (n && off < 2) { g_pend.st[off++] = *p++; n--; }
  if (!n) return;
  size_t b = off - 2;   // posição no corpo
  if (b < g_pend.hdrLen) { size_t c = min(n, g_pend.hdrLen - b); memcpy(g_pend.hdr + b, p, c); p += c; n -= c; b += c; }
  if (n) { size_t di = b - g_pend.hdrLen; size_t c = di < g_pend.cap ? min(n, g_pend.cap - di) : 0; if (c) memcpy(g_pend.dst + di, p, c); }
}
struct Link : UsbRxSink {
  void frameStart(uint8_t type, uint16_t id, uint32_t len) override { matched = type == T_RES && g_pend.active && id == g_pend.id; if (matched) { g_pend.body = 0; g_pendLen = len; } if (type == T_HELLO) g_alive = millis(); }
  void frameData(const uint8_t *p, size_t n, uint32_t off) override { ::frameData(p, n, off); }
  void frameEnd(uint8_t type) override {
    if (type == T_PROBE) { sendFrame(T_BEACON, 0, (const uint8_t *)NAME, strlen(NAME)); return; }
    if (matched && g_pend.active) { g_pend.status = g_pend.st[0] | (g_pend.st[1] << 8); g_pend.body = g_pendLen - 2; xSemaphoreGive(g_doneSem); }
    matched = false;
  }
  void frameAbort() override {   // resposta cortada (cabo solto, computador dormiu): o pedido falha na hora, sem esperar o prazo
    if (matched && g_pend.active) { g_pend.status = -1; g_pend.body = 0; xSemaphoreGive(g_doneSem); }
    matched = false;
  }
  void command(const UsbCmd &c) override { xQueueSend(g_cmdQ, &c, 0); }
};
static Link g_link;
static UsbRx g_rx(g_link);

static void rxTask(void *) {
  static uint8_t buf[512];
  for (;;) {
    int n = Serial.available();
    if (n <= 0) {
      g_rx.tick(millis());   // quadro interrompido, lixo a descartar e linhas de comando à espera do silêncio
      // RX preso: se o computador mandou algo enquanto a placa ligava, o pacote fica na FIFO do USB Serial/JTAG mas o Serial.begin() limpa o aviso
      // da interrupção; ninguém esvazia a FIFO, o computador não consegue mandar mais nada e a recepção morre até o próximo reset (o servidor manda
      // PROBE a cada 3 s, então isso acontecia). Pacote parado na FIFO por ~20 ms sem interrupção pendente = preso: lê aqui e segue.
      static uint8_t stuck = 0;
      if (usb_serial_jtag_ll_rxfifo_data_available() && !(usb_serial_jtag_ll_get_intsts_mask() & USB_SERIAL_JTAG_INTR_SERIAL_OUT_RECV_PKT)) {
        if (++stuck >= 20) { stuck = 0; size_t r = usb_serial_jtag_ll_read_rxfifo(buf, 64); if (r) g_rx.feed(buf, r, millis()); }
      } else stuck = 0;
      vTaskDelay(1); continue;
    }
    size_t r = Serial.read(buf, min(n, 512)); if (!r) continue;
    g_rx.feed(buf, r, millis());
  }
}
void usbLinkInit() {
  g_reqMux = xSemaphoreCreateMutex(); g_doneSem = xSemaphoreCreateBinary(); g_cmdQ = xQueueCreate(UsbRx::PEND_MAX, sizeof(UsbCmd));
  xTaskCreatePinnedToCore(rxTask, "usbrx", 4096, NULL, 4, NULL, 0);
}
