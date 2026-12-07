# Versity Unreal plugin

Editor plugin for Unreal Engine 5.8 (Win64, Mac, Linux). Milestone 1: a **Window > Tools > Versity Locks** tab
listing the locks of the current project.

## Install in a project

Copy or link this folder into `<YourProject>/Plugins/Versity`, then open the project and let the editor build it.

- macOS / Linux: `ln -s /path/to/Versity/unreal/Versity <YourProject>/Plugins/Versity`
- Windows (PowerShell): `New-Item -ItemType Junction -Path <YourProject>\Plugins\Versity -Target C:\path\to\Versity\unreal\Versity`

Build without opening the editor:

```
<UE_5.8>/Engine/Build/BatchFiles/RunUAT.(bat|sh) BuildPlugin -Plugin=<path>/Versity.uplugin -Package=<output dir>
```

## Configuration

Same resolution as the CLI:

| Value | Source, by priority |
|---|---|
| Server URL | `VERSITY_SERVER`, then the CLI config, then `http://localhost:8080` |
| Token | `VERSITY_TOKEN`, then the CLI config (`versity login`) |
| Project ID | first line of the nearest `.versity/project` above the Unreal project |

CLI config location: `%APPDATA%\versity\config.json` (Windows), `~/Library/Application Support/versity/config.json`
(macOS), `$XDG_CONFIG_HOME/versity/config.json` or `~/.config/versity/config.json` (Linux).
