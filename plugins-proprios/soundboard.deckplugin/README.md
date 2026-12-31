# Soundboard

*[English](README.en.md)*

Teclas que tocam os **seus** arquivos de som no computador. Não vem nenhum som junto, não usa conta nem rede.

| Botão | O que faz | O que mostra |
|---|---|---|
| Soundboard: som | toca o arquivo; tocar de novo para. Pode repetir e tem volume próprio | o nome; destacado enquanto toca |
| Soundboard: parar tudo | para todos os sons do plugin | quantos estão tocando |
| Soundboard: volume (knob) | no knob, gire para o volume geral e aperte para parar tudo | o volume |
| Soundboard: volume + / - | o mesmo por tecla, de 5 em 5% (aparelhos sem knob) | o volume |

## Instalar
No app: **Configurações > Plugins de Terceiros > Instalar do GitHub** e cole:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/soundboard.deckplugin
```

## Usar
1. Arraste **Soundboard: som** para uma tecla.
2. Na tela do botão, **Escolher arquivo…** (ou cole o caminho completo), dê um nome se quiser, ajuste o volume e marque **Repetir** se for o caso. **Ouvir** e **Parar** testam dali mesmo.
3. Ponha também **parar tudo** e o volume (knob no MiraBox N4 Pro; teclas + e - no D200H e nas placas ESP32).

O som sai pela **saída de áudio padrão do computador**, não pelo aparelho. Vários sons podem tocar juntos. Trocar de página não interrompe.

## Volume
O volume de cada tecla é multiplicado pelo volume geral. Uma mudança vale **a partir do próximo toque**: os programas de som do sistema não mudam o volume do que já está tocando. Na repetição, no macOS e no Linux, vale na volta seguinte; no Windows, só depois de parar e tocar de novo. Este volume é só o do Soundboard; o volume do computador é a ação nativa do app.

## Por sistema
| Sistema | Programa usado | Formatos | Limites |
|---|---|---|---|
| macOS | [`afplay`](https://ss64.com/mac/afplay.html) (vem no sistema) | WAV, MP3, M4A/AAC, AIFF e outros que o Core Audio abre | ao repetir há um pequeno intervalo |
| Windows | PowerShell do Windows com [`MediaPlayer`](https://learn.microsoft.com/dotnet/api/system.windows.media.mediaplayer) (vem no sistema) | WAV, MP3, WMA, M4A e outros com codec instalado | o som começa com um atraso (o PowerShell abre a cada toque). Edições "N" precisam do Media Feature Pack. [`SoundPlayer`](https://learn.microsoft.com/dotnet/api/system.media.soundplayer) não foi usado: só toca WAV e não tem volume |
| Linux | [`pw-play`](https://docs.pipewire.org/page_man_pw-cat_1.html), senão [`paplay`](https://manpages.debian.org/bookworm/pulseaudio-utils/paplay.1.en.html), senão [`aplay`](https://manpages.debian.org/bookworm/alsa-utils/aplay.1.en.html) | o que a `libsndfile` do sistema abrir: WAV, FLAC, OGG e, nas versões novas, MP3. **Não toca M4A/AAC** | só com `aplay` (ALSA): apenas WAV/AU/VOC e **sem controle de volume** |

Em nenhum sistema dá para escolher outra saída de áudio (nem mandar o som para o microfone de uma chamada) pelo plugin.

## Se não tocar
| Na tecla | Significa | O que fazer |
|---|---|---|
| SEM SOM | nenhum arquivo escolhido | escolha na tela do botão |
| SUMIU | o arquivo não está mais no lugar | escolha de novo |
| CAMINHO? | caminho incompleto | use o caminho completo |
| ERRO | o programa de som não conseguiu tocar | veja o log na tela de Plugins; tente WAV ou MP3 |

O **backup do app guarda o caminho**, não o arquivo: em outro computador, escolha os arquivos de novo. Use só áudios que você tem direito de usar.

## Testado em
Conferido pelo autor em 31/12/2026, no macOS, no MiraBox N4 Pro. Há também testes automáticos com um tocador falso (`node test/plugin-soundboard.ts`, na pasta `node`) e o `afplay` real em volume zero. **Ainda não testado:** D200H, ESP32, Windows e Linux. (o comando do Windows e o do Linux são conferidos nos testes, mas nunca rodaram nesses sistemas).
