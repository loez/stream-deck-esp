# Smart Home (Tuya / Smart Life)

[Português](README.md)

Plugin for Stream Deck ESP: air conditioners, plugs and infrared TVs from your Smart Life / Tuya Smart app, through **your own** Tuya Cloud project and, if you turn it on, over your **local network** (Wi-Fi ACs and plugs). **Compatible, unofficial**: not made or endorsed by Tuya.

- **Install:** in the app, Settings > Third-party Plugins > Install from GitHub, with this folder's address.
- **Getting the keys step by step, terms, quotas and errors:** [full tutorial](../../docs/en/SMART-HOME-PLUGIN.md).
- **Local control (optional, off by default):** in the button settings, "Local control (network)". If the local network does not work, the command goes through the cloud. Infrared always uses the cloud. **Never tested on a real device.**
- **Tested:** **not tested with a real account or devices**; automated tests with a fake cloud and a fake device only (`cd node && npm run test:plugin-tuya`). This version has not been used with a real account or devices yet.
- **Data:** keys stay on your computer, unencrypted, readable by your user, outside backups.
- No dependencies. [MIT](LICENSE) license.
