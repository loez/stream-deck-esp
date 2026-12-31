# Soundboard

*[Português](README.md)*

Keys that play **your own** sound files on the computer. No sounds are bundled; no account or network is used.

| Button | What it does | What it shows |
|---|---|---|
| Soundboard: sound | plays the file; press again to stop. Can repeat and has its own volume | the name; highlighted while playing |
| Soundboard: stop all | stops every sound of the plugin | how many are playing |
| Soundboard: volume (knob) | on a knob, turn for master volume and press to stop all | the volume |
| Soundboard: volume up / down | the same on keys, in 5% steps (devices without knobs) | the volume |

## Install
In the app: **Settings > Third-party Plugins > Install from GitHub** and paste:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/soundboard.deckplugin
```

## Use
1. Drag **Soundboard: sound** to a key.
2. In the button settings, **Choose file…** (or paste the full path), name it if you like, set the volume and check **Repeat** if wanted. **Play** and **Stop** test it right there.
3. Also add **stop all** and the volume (knob on the MiraBox N4 Pro; up/down keys on the D200H and ESP32 boards).

Sound plays on the **computer's default audio output**, not on the device. Several sounds can play at once. Changing pages does not interrupt them.

## Volume
Each key's volume is multiplied by the master volume. A change applies **from the next play**: the system players cannot change the volume of a sound already playing. When repeating, on macOS and Linux it applies on the next round; on Windows only after stopping and playing again. This is the Soundboard volume only; the computer volume is the app's built-in action.

## Per system
| System | Program used | Formats | Limits |
|---|---|---|---|
| macOS | [`afplay`](https://ss64.com/mac/afplay.html) (built in) | WAV, MP3, M4A/AAC, AIFF and whatever else Core Audio opens | a short gap between repeats |
| Windows | Windows PowerShell with [`MediaPlayer`](https://learn.microsoft.com/dotnet/api/system.windows.media.mediaplayer) (built in) | WAV, MP3, WMA, M4A and others with a codec installed | the sound starts with a delay (PowerShell starts on every press). "N" editions need the Media Feature Pack. [`SoundPlayer`](https://learn.microsoft.com/dotnet/api/system.media.soundplayer) was not used: WAV only and no volume |
| Linux | [`pw-play`](https://docs.pipewire.org/page_man_pw-cat_1.html), else [`paplay`](https://manpages.debian.org/bookworm/pulseaudio-utils/paplay.1.en.html), else [`aplay`](https://manpages.debian.org/bookworm/alsa-utils/aplay.1.en.html) | whatever the system's `libsndfile` opens: WAV, FLAC, OGG and, on recent versions, MP3. **No M4A/AAC** | with `aplay` only (ALSA): WAV/AU/VOC only and **no volume control** |

On no system can the plugin pick another audio output (or feed the sound into a call's microphone).

## If it does not play
| On the key (Portuguese app / English app) | Meaning | What to do |
|---|---|---|
| SEM SOM / NO SOUND | no file chosen | choose one in the button settings |
| SUMIU / MISSING | the file is no longer there | choose it again |
| CAMINHO? / PATH? | incomplete path | use the full path |
| ERRO / ERROR | the system player could not play it | check the log on the Plugins screen; try WAV or MP3 |

The **app backup keeps the path**, not the file: on another computer, choose the files again. Only use audio you have the right to use.

## Tested on
Checked by the author on 31 December 2026, on macOS, on the MiraBox N4 Pro. There are also automated tests with a fake player (`node test/plugin-soundboard.ts`, inside `node`) and the real `afplay` at zero volume. **Not tested yet:** D200H, ESP32, Windows and Linux. (the Windows and Linux commands are checked by the tests but have never run on those systems).
