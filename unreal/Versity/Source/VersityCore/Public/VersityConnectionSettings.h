#pragma once

#include "CoreMinimal.h"

/** Everything needed to call the Versity API for one project. */
struct VERSITYCORE_API FVersityConnectionSettings
{
	FString ServerUrl;
	FString Token;
	FString ProjectId;
	/** Absolute path of the .versity/project file the project ID came from. */
	FString ProjectFilePath;
};

struct VERSITYCORE_API FVersityConnectionSettingsResult
{
	bool bSucceeded = false;
	FVersityConnectionSettings Settings;
	FString ErrorMessage;
};

namespace VersityConnectionSettings
{
	/**
	 * Path of the config file written by `versity login`, matching Go's os.UserConfigDir():
	 * %APPDATA%\versity\config.json on Windows, ~/Library/Application Support/versity/config.json on macOS,
	 * $XDG_CONFIG_HOME/versity/config.json (or ~/.config/versity/config.json) on Linux.
	 */
	VERSITYCORE_API FString GetCliConfigFilePath();

	/** Walks up from StartDirectory looking for .versity/project. Returns an empty string when none is found. */
	VERSITYCORE_API FString FindProjectFilePath(const FString& StartDirectory);

	/**
	 * Resolves the settings the same way as the CLI:
	 * server = VERSITY_SERVER, then the CLI config, then http://localhost:8080;
	 * token = VERSITY_TOKEN, then the CLI config;
	 * project ID = first line of the nearest .versity/project above StartDirectory.
	 */
	VERSITYCORE_API FVersityConnectionSettingsResult Load(const FString& StartDirectory);
}
