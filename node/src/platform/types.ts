// Camada de sistema: tudo que muda entre macOS, Windows e Linux (abrir apps, atalhos, mídia, app em foco, lista de apps e ícones, seletor de arquivos, .zip).
// Uma implementação por sistema (mac.ts, win.ts, linux.ts); platform/index.ts escolhe a do sistema em uso. Quem chama (actions, apps, focus, plugins, server) não sabe qual é.
export type Result = [boolean, string];
export type Key = ['code', number] | ['char', string];   // 'code' = código de tecla do macOS (a página de atalhos guarda assim); 'char' = um caractere
export type Front = { bundle: string; name: string };    // app em foco: bundle = identificador estável (bundle id no Mac, nome do .exe no Windows, WM_CLASS no Linux)
export type RunningApp = { ids: string[]; name: string };   // app aberto: ids = os nomes pelos quais um plugin pode pedir por ele
export type AppInfo = { name: string; path: string };     // path = .app (Mac), atalho .lnk (Windows), arquivo .desktop (Linux)

/** O que o player de música está tocando (botão "Tocando agora"). art = URL (http/https/file) da capa, quando o player informa. */
export type NowPlaying = { app: string; state: 'playing' | 'paused'; title: string; artist: string; art?: string };

export type ShellOpts = { timeout: number; maxBytes: number };
export type ShellResult = { code: number; out: string; err: string; timedOut: boolean };
export type BatteryInfo = { percent: number; charging: boolean };
export type NetCounters = { rx: number; tx: number; ifaces?: Record<string, [number, number]> };   // ifaces: nome da placa física -> [rx, tx]
export type ResourceWant = { net?: boolean; battery?: boolean };
export type PlatformResources = { gpu: number | null; ramUsed: number | null; net?: NetCounters | null; battery?: BatteryInfo | null };

export interface Platform {
  /** "Executar comando": roda o texto do usuário no interpretador do sistema (mac/linux: shell de login; Windows: cmd.exe). */
  runShell(command: string, o: ShellOpts): Promise<ShellResult>;
  id: 'darwin' | 'win32' | 'linux';
  /** Nome para mensagens ao usuário. */
  osName: string;
  openApp(name: string, p: string): Promise<Result>;
  quitApp(target: string): Promise<Result>;
  openUrl(u: string): Promise<Result>;
  /** mods: control | option | shift | command | super (já validados); command vira Ctrl fora do Mac; super = tecla Windows/Super (não existe no Mac). */
  hotkey(mods: string[], key: Key): Promise<Result>;
  typeText(text: string, enter: boolean): Promise<Result>;
  media(k: string): Promise<Result>;
  /** App em foco agora (null se não deu para saber, ex.: Linux com Wayland puro). */
  front(): Promise<Front | null>;
  /** Apps abertos agora (eventos de plugin appLaunch/appExit). null = ainda não dá para saber. Sem processo novo a cada chamada. */
  runningApps?(): Promise<RunningApp[] | null>;
  /** Ninguém mais quer saber: encerra o processo auxiliar, se houver. */
  stopRunningApps?(): void;
  /** O caminho é um app instalado (usado para escolher entre o caminho e o nome)? */
  isAppPath(p: string): boolean;
  listApps(): AppInfo[];
  /** Identificador estável do app (casa com Front.bundle); '' se não souber. */
  appId(appPath: string): Promise<string>;
  /** Grava o ícone do app como PNG (até ~256 px) em out. */
  extractIcon(appPath: string, out: string): Promise<boolean>;
  /** Parte opcional da chave do cache de ícones (ex.: tema de ícones ativo no Linux, para trocar de tema invalidar o cache). */
  iconCacheKey?(): Promise<string>;
  /** Abre o seletor nativo; devolve o caminho ou ''. folder/zip: plugins; dir/file: ação "Abrir arquivo ou pasta". */
  pickPath(kind: 'folder' | 'zip' | 'dir' | 'file'): Promise<string>;
  /** Abre um arquivo ou pasta com o programa padrão, como um duplo clique. O caminho é absoluto, já conferido e autorizado (openpath.ts). */
  openPath(p: string): Promise<Result>;
  /** Extrai um .zip em dest (lança se falhar). */
  unzip(zip: string, dest: string): void;
  /** Leituras do sistema para o Monitor de Recursos: GPU (0-100), RAM em uso (bytes), contadores acumulados de rede (rx/tx) e bateria do computador. `want` evita consultar rede/bateria quando nenhum botão usa. */
  resources(want?: ResourceWant): Promise<PlatformResources>;
  /** Controles deslizantes: volume geral do sistema (0-100; null se não deu para ler) e volume de um app (Mac: só Spotify/Music, que têm controle próprio; Linux/Windows: qualquer app que esteja tocando). */
  volumeStep?(delta: number): Promise<{ before: number; want: number; after: number } | null>;   // passo de volume numa chamada só (mac)
  volumeGet(): Promise<number | null>;
  volumeSet(pct: number): Promise<boolean>;
  appVolumeStep?(app: string, delta: number): Promise<{ before: number; want: number; after: number } | null>;   // idem, volume de um app aberto (mac); null = fechado ou sem controle
  appVolumeGet(app: string): Promise<number | null>;
  appVolumeSet(app: string, pct: number): Promise<Result>;
  /** Apps com som agora (nomes em minúsculas): sugestões para o mixer de áudio. */
  audioApps?(): Promise<string[]>;
  /** Faixa em reprodução (ou pausada) no Spotify/Music (Mac) ou em qualquer player MPRIS (Linux, via playerctl). null = nada tocando ou sem suporte (Windows ainda não). */
  nowPlaying?(): Promise<NowPlaying | null>;
  /** Som do sistema mudo? null = não deu para ler (ou sem suporte). */
  muted?(): Promise<boolean | null>;
  /** Aviso no computador (notificação com som) de que uma contagem terminou. */
  alert?(message: string): Promise<void>;
  /** Microfone padrão mudo? null = não deu para ler (sem microfone, ou dispositivo sem controle). */
  micMuted?(): Promise<boolean | null>;
  /** Silencia/reativa o microfone e confere lendo de volta. */
  micSetMuted?(muted: boolean): Promise<Result>;
  /** Janelas/overlays do sistema que roubam o foco por instantes (não contam como "app em foco"). */
  transient: Set<string>;
}

/** Código de tecla do macOS -> nome canônico (para montar o atalho no Windows/Linux). */
export const KEYNAME: Record<number, string> = { 36: 'enter', 48: 'tab', 49: 'space', 51: 'backspace', 53: 'escape', 117: 'delete', 123: 'left', 124: 'right', 125: 'down', 126: 'up',
  115: 'home', 119: 'end', 116: 'pageup', 121: 'pagedown', 122: 'f1', 120: 'f2', 99: 'f3', 118: 'f4', 96: 'f5', 97: 'f6', 98: 'f7', 100: 'f8', 101: 'f9', 109: 'f10', 103: 'f11', 111: 'f12' };
export const keyName = (k: Key): string => (k[0] === 'code' ? KEYNAME[k[1]] ?? '' : k[1].toLowerCase());
