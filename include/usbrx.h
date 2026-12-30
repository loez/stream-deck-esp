// Recepção pela serial: separa os quadros do servidor das linhas de comando digitadas num terminal. Sem nada de Arduino: o teste
// (node/test/firmware-usb.ts) compila este arquivo no computador.
//
// Comandos apagam e mudam configuração (K, X, H, W), então o resto de um quadro interrompido ou corrompido NUNCA pode virar comando:
//  - depois de quadro interrompido ou cabeçalho inválido, tudo é descartado até o próximo cabeçalho válido (ou um silêncio longo);
//  - um comando é uma LINHA inteira (terminada em Enter) com sintaxe exata;
//  - byte que não se digita (binário) também leva ao descarte;
//  - a linha só vale se depois dela a serial ficar um instante quieta, sem nada binário nem outra coisa atrás;
//  - uma linha que não é comando, ou texto colado no fim de um quadro, faz ignorar o resto até a serial ficar quieta.
#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

enum : uint8_t { T_REQ = 1, T_RES = 2, T_HELLO = 3, T_BEACON = 4, T_PROBE = 7 };

// ---- endereço fixo do servidor: "host" ou "host:porta" ----
static inline bool usbrxDigit(char c) { return c >= '0' && c <= '9'; }
static inline bool usbrxAlpha(char c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }
static inline bool usbrxValidHost(const char *s) {
  if (!s) return false;
  const char *colon = strchr(s, ':');
  const size_t n = colon ? (size_t)(colon - s) : strlen(s);
  if (n < 1 || n > 63) return false;
  if (colon) {
    long port = 0; const char *p = colon + 1; if (!*p) return false;
    for (; *p; p++) { if (!usbrxDigit(*p)) return false; port = port * 10 + (*p - '0'); if (port > 65535) return false; }
    if (!port) return false;
  }
  bool numeric = true;
  for (size_t i = 0; i < n; i++) { const char c = s[i]; if (!(usbrxDigit(c) || usbrxAlpha(c) || c == '-' || c == '.')) return false; if (!usbrxDigit(c) && c != '.') numeric = false; }
  if (s[0] == '.' || s[0] == '-' || s[n - 1] == '-') return false;
  if (!numeric) return true;
  int parts = 0, val = -1;   // só dígitos e pontos: tem de ser um IPv4
  for (size_t i = 0; i <= n; i++) {
    if (i == n || s[i] == '.') { if (val < 0) return false; parts++; val = -1; }
    else { val = (val < 0 ? 0 : val * 10) + (s[i] - '0'); if (val > 255) return false; }
  }
  return parts == 4;
}

// ---- comandos de depuração ----
struct UsbCmd { char op; int x, y; char arg[72]; };   // op: A S X K W P T H
static inline bool usbrxInt(const char *&p, int *out) {
  int v = 0, k = 0; while (usbrxDigit(*p) && k < 5) { v = v * 10 + (*p++ - '0'); k++; }
  *out = v; return k > 0 && !usbrxDigit(*p);
}
/** Linha já sem o Enter. false = não é um comando (é ignorada). */
static inline bool usbrxParseCmd(const char *line, UsbCmd *c) {
  memset(c, 0, sizeof *c);
  if (!line || !line[0]) return false;
  c->op = line[0]; const char *p = line + 1;
  if (strchr("ASXKWP", c->op)) return !*p;
  while (*p == ' ') p++;
  if (c->op == 'T') {
    if (!usbrxInt(p, &c->x) || (*p != ',' && *p != ' ')) return false;
    p++; while (*p == ' ') p++;
    return usbrxInt(p, &c->y) && !*p;
  }
  if (c->op == 'H') {
    if (strlen(p) >= sizeof c->arg || (strcmp(p, "-") && !usbrxValidHost(p))) return false;
    memcpy(c->arg, p, strlen(p) + 1); return true;
  }
  return false;
}

struct UsbRxSink {
  virtual void frameStart(uint8_t type, uint16_t id, uint32_t len) = 0;
  virtual void frameData(const uint8_t *p, size_t n, uint32_t off) = 0;
  virtual void frameEnd(uint8_t type) = 0;
  virtual void frameAbort() = 0;                  // o quadro em andamento não vai terminar
  virtual void command(const UsbCmd &c) = 0;
};

class UsbRx {
 public:
  static const int HDR_LEN = 10, LINE_MAX_LEN = 80, PEND_MAX = 4;
  static const uint32_t MAX_PAYLOAD = 8u * 1024 * 1024;
  static const uint32_t FRAME_GAP_MS = 800;    // menor que o intervalo do HELLO (1 s): um quadro cortado não engole os HELLO seguintes
  static const uint32_t JUNK_QUIET_MS = 5000;  // sem cabeçalho válido, só este silêncio volta a aceitar texto
  static const uint32_t CMD_QUIET_MS = 100;
  explicit UsbRx(UsbRxSink &s) : sink(s) {}

  /** Chamar com frequência quando não chega nada. */
  void tick(uint32_t now) {
    const uint32_t gap = now - lastRx;
    if (st != S_TEXT && gap > FRAME_GAP_MS) { if (st == S_PAYLOAD) sink.frameAbort(); st = S_TEXT; discard(); }
    if (junk && gap > JUNK_QUIET_MS) { junk = false; clearLine(); }
    if (gap >= CMD_QUIET_MS) {
      for (int i = 0; i < npend; i++) sink.command(pend[i]);
      npend = 0; if (poison) { poison = false; clearLine(); }
    }
  }

  void feed(const uint8_t *d, size_t n, uint32_t now) {
    if (!n) return;
    tick(now); lastRx = now;
    size_t i = 0;
    while (i < n) {
      switch (st) {
        case S_TEXT: if (d[i] == 0xA5) { st = S_M1; i++; } else text(d[i++]); break;
        case S_M1: if (d[i] == 0x5A) { hdr[0] = 0xA5; hdr[1] = 0x5A; hn = 2; st = S_HDR; i++; } else { st = S_TEXT; discard(); } break;
        case S_HDR:
          hdr[hn++] = d[i++];
          if (hn == HDR_LEN) header();
          break;
        case S_PAYLOAD: {
          const size_t left = plen - pgot, take = n - i < left ? n - i : left;
          sink.frameData(d + i, take, pgot); pgot += take; i += take;
          if (pgot == plen) frameDone();
        } break;
      }
    }
  }

 private:
  enum { S_TEXT, S_M1, S_HDR, S_PAYLOAD };
  UsbRxSink &sink;
  int st = S_TEXT, hn = 0, ll = 0, npend = 0;
  uint8_t hdr[HDR_LEN] = {0}, ftype = 0;
  uint32_t plen = 0, pgot = 0, lastRx = 0;
  bool junk = false, badLine = false, poison = false;
  char line[LINE_MAX_LEN] = {0};
  UsbCmd pend[PEND_MAX];

  void clearLine() { ll = 0; badLine = false; }
  void discard() { junk = true; npend = 0; clearLine(); }
  void frameDone() { st = S_TEXT; poison = true; sink.frameEnd(ftype); }   // o servidor não manda texto: o que vier colado é sobra

  void header() {
    uint8_t x = 0; for (int k = 0; k < 9; k++) x ^= hdr[k];
    const uint32_t len = hdr[5] | (hdr[6] << 8) | (hdr[7] << 16) | ((uint32_t)hdr[8] << 24);
    const uint8_t t = hdr[2];
    // só o que o servidor manda para a placa, no tamanho que cada tipo tem
    const bool ok = x == hdr[9] && ((t == T_RES && len >= 2 && len <= MAX_PAYLOAD) || ((t == T_HELLO || t == T_PROBE) && len <= 16));
    if (!ok) { st = S_TEXT; discard(); return; }
    junk = false; poison = false; npend = 0; clearLine();
    ftype = t; plen = len; pgot = 0;
    sink.frameStart(t, hdr[3] | (hdr[4] << 8), len);
    if (!plen) frameDone(); else st = S_PAYLOAD;
  }

  void text(uint8_t c) {
    if (junk) return;
    if (poison && c >= 0x20 && c <= 0x7E) return;
    if (poison && (c == '\r' || c == '\n')) return;
    if (c == '\r' || c == '\n') {
      if (ll || badLine) {
        while (ll && line[ll - 1] == ' ') ll--; line[ll] = 0;
        if (!badLine && npend < PEND_MAX && usbrxParseCmd(line, &pend[npend])) npend++;
        else { poison = true; npend = 0; }
      }
      clearLine(); return;
    }
    if (c == 0x08 || c == 0x7F) { if (ll) ll--; return; }   // apagar, no terminal
    if (c == 0x1B || c == '\t') { badLine = true; return; }   // setas e afins: estraga só esta linha
    if (c < 0x20 || c > 0x7E) { discard(); return; }
    if (ll < LINE_MAX_LEN - 1) line[ll++] = (char)c; else badLine = true;
  }
};
