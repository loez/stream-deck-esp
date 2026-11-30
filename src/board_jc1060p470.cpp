// Guition JC1060P470C: módulo JC-ESP32P4-M3 (ESP32-P4 rev 3, 16 MB flash, 32 MB PSRAM; Wi-Fi pelo ESP32-C6 via SDIO/esp-hosted)
// com LCD de 7" 1024x600 MIPI-DSI (controlador JD9165) e toque GT911. Ver docs/hardware/JC1060P470.md. Paisagem 1024x600, ~170 ppi.
// Painel: tabela de registros do firmware de fábrica da Guition e temporização do driver esp_lcd_jd9165 da Espressif (Apache-2.0).
// Backlight e toque medidos nesta placa (diferem do BSP da ESP32-P4-Function-EV-Board, que tem outro painel).
#include "board.h"
#include <Wire.h>
#include "esp_lcd_mipi_dsi.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_io.h"
#include "esp_ldo_regulator.h"
#include "esp_heap_caps.h"
#include "esp_cache.h"
#include "driver/gpio.h"

#define PIN_I2C_SDA 7
#define PIN_I2C_SCL 8
#define PIN_LCD_RST 27
#define PIN_BL 23        // medido nesta placa (na EV Board da Espressif é o 26; a demo de fábrica desta placa usava o 23)
#define DSI_PHY_LDO_CHAN 3      // LDO_VO3 alimenta o VDD_MIPI_DPHY
#define DSI_PHY_LDO_MV 2500
#define DSI_LANES 2
#define DSI_LANE_MBPS 750       // o mesmo do firmware de fábrica e do driver esp_lcd_jd9165
#define DPI_CLOCK_MHZ 50        // 50 MHz / ((1024+20+136+160) x (600+2+12+20)) = ~59 Hz
#define DRAW_LINES 60           // altura de cada buffer de desenho do LVGL (dois, na PSRAM)

// fill: o LVGL desenha na PSRAM e o DMA2D copia para o frame buffer (também PSRAM); bem mais folga que o SPI da ES3C28P
const BoardInfo BOARD = {"JC1060P470C", 1024, 600, 170, 6000000};
#define SW (BOARD.w)
#define SH (BOARD.h)

// ---------------- Display (MIPI-DSI: DBI para comandos, DPI para o vídeo; frame buffer do driver na PSRAM) ----------------
static esp_lcd_panel_io_handle_t lcdIo;
static esp_lcd_panel_handle_t lcdPanel;
static SemaphoreHandle_t flushSem; static volatile bool flushBusy;
static lv_display_t *g_lvDisp;   // o driver exige o contexto do callback na RAM interna (o lv_display_t vive na PSRAM): fica aqui


static bool IRAM_ATTR onColorDone(esp_lcd_panel_handle_t, esp_lcd_dpi_panel_event_data_t *, void *) {   // o buffer do LVGL já foi copiado para o frame buffer
  BaseType_t hp = pdFALSE; flushBusy = false;
  lv_display_flush_ready(g_lvDisp);
  xSemaphoreGiveFromISR(flushSem, &hp); return hp == pdTRUE;
}
static void flushWait_cb(lv_display_t *) { while (flushBusy) xSemaphoreTake(flushSem, pdMS_TO_TICKS(2)); }
static void lcdCmd(uint8_t c, std::initializer_list<uint8_t> d = {}) {
  esp_lcd_panel_io_tx_param(lcdIo, c, d.size() ? d.begin() : nullptr, d.size());
}
static void lcdInit(lv_display_t *disp) {
  g_lvDisp = disp;
  static esp_ldo_channel_handle_t ldo;
  esp_ldo_channel_config_t lc = {}; lc.chan_id = DSI_PHY_LDO_CHAN; lc.voltage_mv = DSI_PHY_LDO_MV;
  ESP_ERROR_CHECK(esp_ldo_acquire_channel(&lc, &ldo));

  esp_lcd_dsi_bus_handle_t bus;
  esp_lcd_dsi_bus_config_t bc = {};
  bc.bus_id = 0; bc.num_data_lanes = DSI_LANES; bc.phy_clk_src = MIPI_DSI_PHY_PLLREF_CLK_SRC_DEFAULT; bc.lane_bit_rate_mbps = DSI_LANE_MBPS;
  ESP_ERROR_CHECK(esp_lcd_new_dsi_bus(&bc, &bus));
  esp_lcd_dbi_io_config_t ic = {}; ic.virtual_channel = 0; ic.lcd_cmd_bits = 8; ic.lcd_param_bits = 8;
  ESP_ERROR_CHECK(esp_lcd_new_panel_io_dbi(bus, &ic, &lcdIo));

  // Painel JD9165 (não EK79007: o firmware de fábrica carrega o driver esp_lcd_jd9165). O driver oficial só manda 0x11/0x29; a configuração
  // do painel é a tabela de registros abaixo, extraída do firmware de fábrica da Guition (os registros 0x30 trocam a página).
  // Sem ela o painel só mostra imagem se outro firmware o tiver configurado antes e ele não tiver perdido a energia.
  digitalWrite(PIN_LCD_RST, LOW); delay(10); digitalWrite(PIN_LCD_RST, HIGH); delay(20);
  lcdCmd(0x01); delay(120);   // reset por software (não dependemos de saber qual pino reseta o painel nesta placa)
  lcdCmd(0x36, {0x00});       // MADCTL: RGB, sem espelhamento
  lcdCmd(0x30, {0x00}); lcdCmd(0xF7, {0x49, 0x61, 0x02, 0x00});
  lcdCmd(0x30, {0x01}); lcdCmd(0x04, {0x0C}); lcdCmd(0x05, {0x08}); lcdCmd(0x0B, {0x11}); lcdCmd(0x20, {0x04}); lcdCmd(0x1F, {0x05});
  lcdCmd(0x23, {0x38}); lcdCmd(0x28, {0x18}); lcdCmd(0x29, {0x29}); lcdCmd(0x2A, {0x01}); lcdCmd(0x2B, {0x29}); lcdCmd(0x2C, {0x01});
  lcdCmd(0x30, {0x02}); lcdCmd(0x00, {0x05}); lcdCmd(0x01, {0x22}); lcdCmd(0x02, {0x08}); lcdCmd(0x03, {0x12}); lcdCmd(0x04, {0x16});
  lcdCmd(0x05, {0x64}); lcdCmd(0x06, {0x00}); lcdCmd(0x07, {0x00}); lcdCmd(0x08, {0x78}); lcdCmd(0x09, {0x00}); lcdCmd(0x0A, {0x04});
  lcdCmd(0x0B, {0x16, 0x17, 0x0B, 0x0D, 0x0D, 0x0D, 0x11, 0x10, 0x07, 0x07, 0x09});
  lcdCmd(0x0C, {0x09, 0x1E, 0x1E, 0x1C, 0x1C, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D});
  lcdCmd(0x0D, {0x0A, 0x05, 0x0B, 0x0D, 0x0D, 0x0D, 0x11, 0x10, 0x06, 0x06, 0x08});
  lcdCmd(0x0E, {0x08, 0x1F, 0x1F, 0x1D, 0x1D, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D});
  lcdCmd(0x0F, {0x0A, 0x05, 0x0D, 0x0B, 0x0D, 0x0D, 0x11, 0x10, 0x1D, 0x1D, 0x1F});
  lcdCmd(0x10, {0x1F, 0x08, 0x08, 0x06, 0x06, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D});
  lcdCmd(0x11, {0x16, 0x17, 0x0D, 0x0B, 0x0D, 0x0D, 0x11, 0x10, 0x1C, 0x1C, 0x1E});
  lcdCmd(0x12, {0x1E, 0x09, 0x09, 0x07, 0x07, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D});
  lcdCmd(0x13, {0x00, 0x00, 0x00, 0x00}); lcdCmd(0x14, {0x00, 0x00, 0x41, 0x41}); lcdCmd(0x15, {0x00, 0x00, 0x00, 0x00});
  lcdCmd(0x17, {0x00}); lcdCmd(0x18, {0x85}); lcdCmd(0x19, {0x06, 0x09}); lcdCmd(0x1A, {0x05, 0x08}); lcdCmd(0x1B, {0x0A, 0x04});
  lcdCmd(0x26, {0x00}); lcdCmd(0x27, {0x00});
  lcdCmd(0x30, {0x06});   // gama
  lcdCmd(0x12, {0x3F, 0x25, 0x27, 0x35, 0x1D, 0x1B, 0x1B, 0x1A, 0x18, 0x0A, 0x2A, 0x21, 0x19, 0x30});
  lcdCmd(0x13, {0x3F, 0x26, 0x27, 0x35, 0x1E, 0x1C, 0x1C, 0x1A, 0x18, 0x0B, 0x2A, 0x21, 0x19, 0x30});
  lcdCmd(0x30, {0x0A}); lcdCmd(0x02, {0x4F}); lcdCmd(0x0B, {0x40});
  lcdCmd(0x30, {0x0D}); lcdCmd(0x0D, {0x04}); lcdCmd(0x10, {0x05}); lcdCmd(0x11, {0x0C}); lcdCmd(0x12, {0x05}); lcdCmd(0x13, {0x0C});
  lcdCmd(0x30, {0x00}); lcdCmd(0x3A, {0x55});
  lcdCmd(0x11, {0x00}); delay(120);   // sai do sleep
  lcdCmd(0x29, {0x00}); delay(20);    // liga a imagem

  esp_lcd_dpi_panel_config_t pc = {};
  pc.virtual_channel = 0; pc.dpi_clk_src = MIPI_DSI_DPI_CLK_SRC_DEFAULT; pc.dpi_clock_freq_mhz = DPI_CLOCK_MHZ;
  pc.in_color_format = LCD_COLOR_FMT_RGB565; pc.out_color_format = LCD_COLOR_FMT_RGB888; pc.num_fbs = 1;   // frame buffer em RGB565 (formato nativo do LVGL, sem trocar bytes); a ponte DSI manda 24 bits (sem isso: cores trocadas e listras)
  pc.video_timing.h_size = SW; pc.video_timing.v_size = SH;
  pc.video_timing.hsync_pulse_width = 20; pc.video_timing.hsync_back_porch = 136; pc.video_timing.hsync_front_porch = 160;   // temporização do driver esp_lcd_jd9165
  pc.video_timing.vsync_pulse_width = 2; pc.video_timing.vsync_back_porch = 12; pc.video_timing.vsync_front_porch = 20;
  ESP_ERROR_CHECK(esp_lcd_new_panel_dpi(bus, &pc, &lcdPanel));
  ESP_ERROR_CHECK(esp_lcd_dpi_panel_enable_dma2d(lcdPanel));   // cópia buffer do LVGL -> frame buffer pelo DMA2D (CPU livre)
  esp_lcd_dpi_panel_event_callbacks_t cb = {}; cb.on_color_trans_done = onColorDone;
  ESP_ERROR_CHECK(esp_lcd_dpi_panel_register_event_callbacks(lcdPanel, &cb, nullptr));
  ESP_ERROR_CHECK(esp_lcd_panel_init(lcdPanel));
  void *fb = nullptr;   // começa preto (o frame buffer novo vem com lixo da PSRAM)
  if (esp_lcd_dpi_panel_get_frame_buffer(lcdPanel, 1, &fb) == ESP_OK && fb) { memset(fb, 0, SW * SH * 2); esp_cache_msync(fb, SW * SH * 2, ESP_CACHE_MSYNC_FLAG_DIR_C2M); }
}
static void flush_cb(lv_display_t *disp, const lv_area_t *a, uint8_t *px) {
  flushBusy = true;
  if (esp_lcd_panel_draw_bitmap(lcdPanel, a->x1, a->y1, a->x2 + 1, a->y2 + 1, px) != ESP_OK) { flushBusy = false; lv_display_flush_ready(disp); }
}

// ---------------- Toque GT911 (I2C 0x5D ou 0x14, conforme o estado do INT no reset; aqui RST/INT não estão ligados) ----------------
static uint8_t tpAddr = 0;
static int tpMaxX = 1024, tpMaxY = 600;   // resolução configurada no GT911 (lida no início): o firmware de fábrica indicava 800x480
static bool tpRead(uint16_t reg, uint8_t *buf, int n) {
  Wire.beginTransmission(tpAddr); Wire.write(reg >> 8); Wire.write(reg & 0xFF);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(tpAddr, (uint8_t)n) != n) return false;
  for (int i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}
static void tpWrite(uint16_t reg, uint8_t v) {
  Wire.beginTransmission(tpAddr); Wire.write(reg >> 8); Wire.write(reg & 0xFF); Wire.write(v); Wire.endTransmission();
}
static void tpInit() {
  for (uint8_t a : {(uint8_t)0x5D, (uint8_t)0x14}) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { tpAddr = a; break; } }
  if (!tpAddr) { Serial.println("[toque] GT911 nao encontrado"); return; }
  uint8_t id[4] = {0}, cfg[4];
  tpRead(0x8140, id, 4);
  if (tpRead(0x8048, cfg, 4)) { int mx = cfg[0] | (cfg[1] << 8), my = cfg[2] | (cfg[3] << 8); if (mx > 0 && my > 0) { tpMaxX = mx; tpMaxY = my; } }
  Serial.printf("[toque] GT911 id %.4s em 0x%02X, resolucao %dx%d\n", (const char *)id, tpAddr, tpMaxX, tpMaxY);
}

void boardInit() {
  gpio_hold_dis((gpio_num_t)PIN_BL);   // o "desligar" trava o backlight apagado (gpio_hold_en): destrava ao ligar de novo
  pinMode(PIN_BL, OUTPUT); digitalWrite(PIN_BL, LOW);
  pinMode(PIN_LCD_RST, OUTPUT); digitalWrite(PIN_LCD_RST, HIGH);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, 400000);
  tpInit();
}
void boardDisplayInit(lv_display_t *disp) {
  flushSem = xSemaphoreCreateBinary();
  lv_display_set_flush_cb(disp, flush_cb); lv_display_set_flush_wait_cb(disp, flushWait_cb);
  lcdInit(disp);
  const size_t BUF = SW * DRAW_LINES * 2;
  void *b1 = heap_caps_aligned_alloc(64, BUF, MALLOC_CAP_SPIRAM), *b2 = heap_caps_aligned_alloc(64, BUF, MALLOC_CAP_SPIRAM);
  lv_display_set_buffers(disp, b1, b2, BUF, LV_DISPLAY_RENDER_MODE_PARTIAL);
}
bool boardFlushIdle() { return !flushBusy; }
void boardBacklight(int v) { analogWrite(PIN_BL, v); }
uint32_t boardBatteryMv() { return 0; }   // a placa tem conector de bateria, mas o pino de medição ainda não foi identificado: 0 = sem bateria
void boardPowerOff() {
  analogWrite(PIN_BL, 0); ledcDetach(PIN_BL); pinMode(PIN_BL, OUTPUT); digitalWrite(PIN_BL, LOW);
  gpio_hold_en((gpio_num_t)PIN_BL);
  lcdCmd(0x28); lcdCmd(0x10); delay(120);   // display off + sleep in
}

// Coordenadas: nesta placa o GT911 já está na orientação da tela (o BSP da EV Board da Espressif espelha os dois eixos; aqui isso invertia o toque: medido); só escala da resolução do GT911 para a da tela
bool boardTouch(int *x, int *y) {
  static bool down = false; static int lx = 0, ly = 0; static uint32_t at = 0;
  if (!tpAddr) return false;
  uint8_t st;
  if (!tpRead(0x814E, &st, 1)) return false;
  if (!(st & 0x80)) { if (down && millis() - at > 120) down = false; *x = lx; *y = ly; return down; }   // sem leitura nova: mantém o último estado por um instante
  uint8_t n = st & 0x0F, p[4];
  if (n > 0 && n <= 5 && tpRead(0x8150, p, 4)) {
    int rx = p[0] | (p[1] << 8), ry = p[2] | (p[3] << 8);
    lx = constrain(rx * SW / tpMaxX, 0, SW - 1); ly = constrain(ry * SH / tpMaxY, 0, SH - 1);
    down = true; at = millis();
  } else down = false;
  tpWrite(0x814E, 0);
  *x = lx; *y = ly; return down;
}
