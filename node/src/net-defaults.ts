// Ajustes de rede do processo do servidor (importado por quem sai para a internet).
// O Node tenta cada endereço (IPv6/IPv4) por só 250 ms antes de desistir ("Happy Eyeballs"). Servidores distantes, como o do Open-Meteo visto do Brasil,
// levam mais que isso só para abrir a conexão e, sem rota IPv6, o fetch() terminava em "fetch failed" (ETIMEDOUT) com o navegador e o curl funcionando.
import net from 'node:net';

export const CONNECT_ATTEMPT_MS = 2500;
net.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_ATTEMPT_MS);
