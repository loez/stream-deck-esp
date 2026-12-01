// Lançador de apps opcional: volta para um firmware "lançador" gravado na partição factory.
// Serve para quem divide a flash entre vários firmwares (este numa partição ota_N, um lançador na factory que
// escolhe qual iniciar). Ver docs/hardware/JC1060P470.md, "Vários firmwares na mesma placa".
// Gesto: tocar na faixa de cima da tela (y < APPS_EDGE) e puxar para baixo mais de APPS_PULL px; serial: A.
// Com a tabela de partições padrão (sem factory), que é o caso normal, nada acontece: o firmware segue como sempre.
#pragma once
#include <Arduino.h>
#include "esp_ota_ops.h"
#include "esp_partition.h"

#define APPS_EDGE 30
#define APPS_PULL 160

static inline const esp_partition_t *appsInicio() {
  return esp_partition_find_first(ESP_PARTITION_TYPE_APP, ESP_PARTITION_SUBTYPE_APP_FACTORY, NULL);
}

// Chamar da loopTask (pilha interna: grava a otadata na flash). Não retorna se der certo.
static inline void appsVoltarInicio() {
  const esp_partition_t *f = appsInicio();
  if (!f) { Serial.println("[apps] sem lancador (tabela de particoes padrao)"); return; }
  esp_err_t e = esp_ota_set_boot_partition(f);
  Serial.printf("[apps] voltar ao inicio: %s\n", esp_err_to_name(e));
  if (e == ESP_OK) { delay(100); esp_restart(); }
}

// Alimentar com cada leitura do toque; devolve true uma vez quando o gesto se completa.
struct AppsGesto {
  int y0 = -1; bool fired = false;
  bool feed(bool down, int y) {
    if (!down) { y0 = -1; fired = false; return false; }
    if (y0 < 0) y0 = y;
    if (!fired && y0 < APPS_EDGE && y - y0 > APPS_PULL) { fired = true; return true; }
    return false;
  }
};
