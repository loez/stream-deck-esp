# JMGO Projector (Android TV)

[Português](README.md)

Plugin for Stream Deck ESP: power, volume and mute for a JMGO Android TV projector over the local network. **Unofficial**: not related to JMGO or Google.

- **Install:** in the app, Settings > Third-party Plugins > Install from GitHub, with this folder's address.
- **Pairing, Wake-on-LAN, terms and troubleshooting:** [tutorial](../../docs/en/JMGO-PROJECTOR-PLUGIN.md).
- **Tested:** automated tests with a fake device only (`cd node && npm run test:plugin-jmgo`). This version has not been paired with a real projector yet.
- No dependencies. [MIT](LICENSE) license. Protocol field numbers follow the [androidtv-remote](https://github.com/louis49/androidtv-remote) project (own implementation, no code copied).
