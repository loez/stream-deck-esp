# Responde de qual conta e o outro lado de uma conexao local (node/src/access.ts). Fica aberto lendo a entrada:
#   "id enderecoCliente portaCliente enderecoServidor portaServidor"  ->  "id same|other|unknown"
# Usa a tabela TCP do Windows (GetExtendedTcpTable) para achar o processo e compara o usuario (SID) dele com o desta conta.
# So ASCII e C# 5: tem de rodar no Windows PowerShell 5.1.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Principal;

public static class DeckPeer {
  [DllImport("iphlpapi.dll", SetLastError = true)]
  static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int family, int tableClass, uint reserved);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll", SetLastError = true)]
  static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

  static string Plain(IPAddress a) {
    string s = a.ToString().ToLowerInvariant();
    return s.StartsWith("::ffff:") ? s.Substring(7) : s;
  }
  static int Port(int raw) { return ((raw & 0xff) << 8) | ((raw >> 8) & 0xff); }
  static IPAddress Address(IntPtr p, int offset, int length) {
    byte[] b = new byte[length];
    for (int i = 0; i < length; i++) b[i] = Marshal.ReadByte(p, offset + i);
    return new IPAddress(b);
  }

  // PID do socket ESTABELECIDO do cliente (local = cliente, remoto = servidor); 0 se nao achou.
  static int FindPid(int family, string caddr, int cport, string saddr, int sport) {
    int size = 0;
    GetExtendedTcpTable(IntPtr.Zero, ref size, false, family, 5, 0);
    for (int attempt = 0; attempt < 4; attempt++) {
      size += 8192;
      IntPtr buf = Marshal.AllocHGlobal(size);
      try {
        uint rc = GetExtendedTcpTable(buf, ref size, false, family, 5, 0);
        if (rc == 122) continue;
        if (rc != 0) return 0;
        int count = Marshal.ReadInt32(buf);
        int row = family == 2 ? 24 : 56;
        for (int i = 0; i < count; i++) {
          int o = 4 + i * row;
          int state, lport, rport, pid;
          if (family == 2) {
            state = Marshal.ReadInt32(buf, o); lport = Port(Marshal.ReadInt32(buf, o + 8));
            rport = Port(Marshal.ReadInt32(buf, o + 16)); pid = Marshal.ReadInt32(buf, o + 20);
          } else {
            lport = Port(Marshal.ReadInt32(buf, o + 20)); rport = Port(Marshal.ReadInt32(buf, o + 44));
            state = Marshal.ReadInt32(buf, o + 48); pid = Marshal.ReadInt32(buf, o + 52);
          }
          if (state != 5 || lport != cport || rport != sport) continue;
          IPAddress l = family == 2 ? Address(buf, o + 4, 4) : Address(buf, o, 16);
          IPAddress r = family == 2 ? Address(buf, o + 12, 4) : Address(buf, o + 24, 16);
          if (Plain(l) == caddr && Plain(r) == saddr) return pid;
        }
        return 0;
      } finally { Marshal.FreeHGlobal(buf); }
    }
    return 0;
  }

  public static string Check(string caddr, int cport, string saddr, int sport) {
    int pid = caddr.IndexOf(':') < 0 ? FindPid(2, caddr, cport, saddr, sport) : 0;
    if (pid == 0) pid = FindPid(23, caddr, cport, saddr, sport);   // cliente IPv6 (ou IPv4 mapeado)
    if (pid <= 0) return "unknown";
    // processo de outra conta: o Windows nega a abertura (5 = acesso negado)
    IntPtr process = OpenProcess(0x1000, false, (uint)pid);
    if (process == IntPtr.Zero) return Marshal.GetLastWin32Error() == 5 ? "other" : "unknown";
    try {
      IntPtr token;
      if (!OpenProcessToken(process, 8, out token)) return "unknown";
      try {
        using (WindowsIdentity them = new WindowsIdentity(token))
        using (WindowsIdentity me = WindowsIdentity.GetCurrent())
          return them.User.Value == me.User.Value ? "same" : "other";
      } finally { CloseHandle(token); }
    } finally { CloseHandle(process); }
  }
}
'@

[Console]::Out.WriteLine('ready')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $f = $line.Trim().Split(' ')
  if ($f.Length -ne 5) { continue }
  $v = 'unknown'
  try { $v = [DeckPeer]::Check($f[1], [int]$f[2], $f[3], [int]$f[4]) } catch { }
  [Console]::Out.WriteLine($f[0] + ' ' + $v)
}
