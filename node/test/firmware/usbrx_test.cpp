// Testes de include/usbrx.h no computador (compilado por ../firmware-usb.ts).
#include "../../../include/usbrx.h"
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

struct Rec : UsbRxSink {
  std::vector<std::string> cmds; int ends = 0, aborts = 0; std::string last, body;
  void frameStart(uint8_t, uint16_t, uint32_t) override { body.clear(); }
  void frameData(const uint8_t *p, size_t n, uint32_t) override { body.append((const char *)p, n); }
  void frameEnd(uint8_t t) override { ends++; last = std::to_string(t) + ":" + body; }
  void frameAbort() override { aborts++; }
  void command(const UsbCmd &c) override { std::string s(1, c.op); if (c.op == 'H') s += c.arg; if (c.op == 'T') s += std::to_string(c.x) + "," + std::to_string(c.y); cmds.push_back(s); }
};
static std::string frame(uint8_t type, uint16_t id, const std::string &p) {
  std::string h = {(char)0xA5, 0x5A, (char)type, (char)(id & 255), (char)(id >> 8), (char)(p.size() & 255), (char)((p.size() >> 8) & 255), (char)((p.size() >> 16) & 255), 0};
  char x = 0; for (char c : h) x ^= c; return h + x + p;
}
static std::string all(const Rec &r) { std::string s; for (auto &c : r.cmds) s += c + ";"; return s; }

static int fails = 0, total = 0;
#define CHECK(cond, ...) do { total++; if (!(cond)) { fails++; printf("FALHOU linha %d: ", __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)

struct Sim {   // relógio simulado: tick de 1 em 1 ms no silêncio, como a task da placa
  Rec r; UsbRx rx{r}; uint32_t now = 1000;
  void send(const std::string &s) { rx.feed((const uint8_t *)s.data(), s.size(), now); now++; }
  void quiet(uint32_t ms) { for (uint32_t i = 0; i < ms; i++) rx.tick(++now); }
};
static const std::string HELLO = frame(T_HELLO, 0, std::string(1, 1));
// payload "binário" com comandos embutidos, como os bytes de uma imagem podem ter
static const std::string EVIL = std::string("....S....\nK\nX\r\nW\nH lixo.local\n") + "\nA\n" + std::string(200, '.') + "\nK\n";

int main() {
  { Sim s; for (const char *c : {"S\n", "H 192.168.0.10\r\n", "H 10.0.0.2:8800\n", "H -\n", "Hmeu-pc.local\n", "T 10,200\n", "X\n", "K\r", "W\n", "P\n", "A\n"}) { s.send(c); s.quiet(900); }
    CHECK(all(s.r) == "S;H192.168.0.10;H10.0.0.2:8800;H-;Hmeu-pc.local;T10,200;X;K;W;P;A;", "comandos pelo terminal: %s", all(s.r).c_str()); }
  { Sim s; for (char c : std::string("S\r\n")) { s.send(std::string(1, c)); s.quiet(300); } CHECK(all(s.r) == "S;", "digitado tecla a tecla: %s", all(s.r).c_str()); }
  { Sim s; s.send("Z\x7f" "S\n"); s.quiet(200); CHECK(all(s.r) == "S;", "apagar no terminal: %s", all(s.r).c_str()); }
  { Sim s; s.send("S"); s.quiet(2000); CHECK(all(s.r) == "", "sem Enter não executa: %s", all(s.r).c_str()); }
  { Sim s; s.send("K is for kite\nKK\n K\nH 999.1.1.1\nH ab#cd\nH a.b:0\nT 1\n...S....\n"); s.quiet(200); CHECK(all(s.r) == "", "linhas que não são comando: %s", all(s.r).c_str()); }
  // recebimento normal
  { Sim s; s.send(HELLO); std::string res = frame(T_RES, 7, std::string("\xC8\x00", 2) + EVIL); for (size_t o = 0; o < res.size(); o += 7) { s.send(res.substr(o, 7)); s.quiet(1); }
    CHECK(s.r.ends == 2 && s.r.last.size() == 2 + 2 + EVIL.size() && all(s.r) == "", "quadro inteiro em pedaços: %d %zu %s", s.r.ends, s.r.last.size(), all(s.r).c_str()); }
  // quadro interrompido: o resto chega depois (computador dormiu, servidor travou)
  for (uint32_t gap : {900u, 1500u, 4000u, 14000u, 60000u}) {
    Sim s; std::string res = frame(T_RES, 7, std::string("\xC8\x00", 2) + std::string(4000, 'z') + EVIL);
    s.send(res.substr(0, 100)); s.quiet(gap); s.send(res.substr(100)); s.quiet(1000);
    CHECK(all(s.r) == "" && s.r.aborts == 1, "interrompido %u ms: cmds=%s aborts=%d", gap, all(s.r).c_str(), s.r.aborts);
    s.send(HELLO); s.send(frame(T_RES, 8, std::string("\xC8\x00ok", 4))); CHECK(s.r.last == std::string("2:\xC8\x00ok", 6), "volta a receber depois de %u ms", gap);
  }
  { Sim s; std::string res = frame(T_RES, 7, std::string("\xC8\x00", 2) + EVIL); s.send(res.substr(0, 20)); s.quiet(1500); s.send("....S....\nK\n"); s.quiet(1000); CHECK(all(s.r) == "", "reprodução da auditoria: %s", all(s.r).c_str()); }
  // 1 bit trocado em cada posição do cabeçalho (inclusive no A5 5A)
  for (int byte = 0; byte < UsbRx::HDR_LEN; byte++) for (int bit = 0; bit < 8; bit++) {
    Sim s; std::string res = frame(T_RES, 7, std::string("\xC8\x00", 2) + EVIL); res[byte] ^= (char)(1 << bit);
    s.send(res); s.quiet(3000); CHECK(all(s.r) == "", "bit %d do byte %d: %s", bit, byte, all(s.r).c_str());
    s.send(HELLO); s.quiet(1000); s.send(HELLO); s.send(frame(T_RES, 8, std::string("\xC8\x00ok", 4))); CHECK(s.r.last == std::string("2:\xC8\x00ok", 6), "ressincroniza (byte %d bit %d)", byte, bit);
  }
  // bytes perdidos no meio: o quadro engole o começo do seguinte e o resto sobra
  { Sim s; std::string a = frame(T_RES, 1, std::string("\xC8\x00", 2) + std::string(100, 'q')), b = frame(T_RES, 2, std::string("\xC8\x00\x89\x00", 4) + EVIL); s.send(a.substr(0, 60) + b); s.quiet(3000); CHECK(all(s.r) == "", "bytes perdidos: %s", all(s.r).c_str()); }
  // HELLO continuando a cada 1 s não prende a recepção numa resposta cortada
  { Sim s; std::string res = frame(T_RES, 7, std::string("\xC8\x00", 2) + std::string(5000, 'z'));
    s.send(res.substr(0, 100)); s.quiet(100); s.send(HELLO); s.quiet(1000); CHECK(s.r.aborts == 1, "cortada com HELLO: aborta no 1º intervalo (%d)", s.r.aborts); s.send(HELLO); s.send(frame(T_RES, 9, std::string("\xC8\x00ok", 4))); CHECK(s.r.last == std::string("2:\xC8\x00ok", 6), "e volta a receber"); }
  // depois do descarte, o terminal volta a funcionar com alguns segundos de silêncio
  { Sim s; s.send("\x01"); s.send("S\n"); s.quiet(200); CHECK(all(s.r) == "", "lixo: descarta"); s.quiet(6000); s.send("S\n"); s.quiet(200); CHECK(all(s.r) == "S;", "depois do silêncio: %s", all(s.r).c_str()); }
  // sobra que começa exatamente num comando: o que vem atrás derruba
  { Sim s; s.send("\x01"); s.quiet(6000); s.send("K\nzzzz nada\n"); s.quiet(200); CHECK(all(s.r) == "", "comando seguido de sobra: %s", all(s.r).c_str()); s.send("S\n"); s.quiet(200); CHECK(all(s.r) == "S;", "linha errada não trava o terminal: %s", all(s.r).c_str()); }
  { Sim s; s.send("K\n\x88\x01"); s.quiet(200); CHECK(all(s.r) == "", "comando seguido de binário: %s", all(s.r).c_str()); }
  { Sim s; s.send(HELLO + "K\n"); s.quiet(200); CHECK(all(s.r) == "", "texto colado num quadro: %s", all(s.r).c_str()); s.send("S\n"); s.quiet(200); CHECK(all(s.r) == "S;", "terminal depois do quadro"); }
  // bytes aleatórios
  { Sim s; srand(1); for (int i = 0; i < 2000; i++) { std::string g; for (int k = rand() % 600; k >= 0; k--) g += (char)(rand() >> 7); s.send(g); s.quiet(rand() % 3 ? 1 : 900 + rand() % 7000); } CHECK(all(s.r) == "", "aleatório: %s", all(s.r).c_str()); }
  CHECK(usbrxValidHost("192.168.1.1") && usbrxValidHost("a.local:65535") && !usbrxValidHost("#Y\xf9@") && !usbrxValidHost("W=\x27K\xe9W\xf7") && !usbrxValidHost("1.2.3") && !usbrxValidHost("x:70000") && !usbrxValidHost(""), "validação do endereço");
  printf("%d verificacoes, %d falhas\n", total, fails);
  return fails ? 1 : 0;
}
