#include "VersityConnectionSettings.h"

#include "Dom/JsonObject.h"
#include "HAL/PlatformMisc.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
	const TCHAR* DefaultServerUrl = TEXT("http://localhost:8080");
	const int32 MaxParentDirectoriesToSearch = 64;

	FString FirstNonEmpty(const TArray<FString>& Candidates)
	{
		for (const FString& Candidate : Candidates)
		{
			if (!Candidate.IsEmpty())
			{
				return Candidate;
			}
		}
		return FString();
	}

	FString ReadEnvironmentVariable(const TCHAR* Name)
	{
		return FPlatformMisc::GetEnvironmentVariable(Name).TrimStartAndEnd();
	}

	FString GetUserConfigDirectory()
	{
#if PLATFORM_WINDOWS
		return ReadEnvironmentVariable(TEXT("APPDATA"));
#elif PLATFORM_MAC
		const FString HomeDirectory = ReadEnvironmentVariable(TEXT("HOME"));
		return HomeDirectory.IsEmpty() ? FString() : FPaths::Combine(HomeDirectory, TEXT("Library"), TEXT("Application Support"));
#else
		const FString XdgConfigHome = ReadEnvironmentVariable(TEXT("XDG_CONFIG_HOME"));
		if (!XdgConfigHome.IsEmpty() && !FPaths::IsRelative(XdgConfigHome))
		{
			return XdgConfigHome;
		}
		const FString HomeDirectory = ReadEnvironmentVariable(TEXT("HOME"));
		return HomeDirectory.IsEmpty() ? FString() : FPaths::Combine(HomeDirectory, TEXT(".config"));
#endif
	}

	/** Reads server and token from the CLI config. A missing file is not an error: the user may rely on environment variables. */
	bool ReadCliConfig(FString& OutServerUrl, FString& OutToken, FString& OutErrorMessage)
	{
		const FString ConfigFilePath = VersityConnectionSettings::GetCliConfigFilePath();
		if (ConfigFilePath.IsEmpty() || !FPaths::FileExists(ConfigFilePath))
		{
			return true;
		}

		FString Content;
		if (!FFileHelper::LoadFileToString(Content, *ConfigFilePath))
		{
			OutErrorMessage = FString::Printf(TEXT("Could not read the Versity CLI config at %s."), *ConfigFilePath);
			return false;
		}

		TSharedPtr<FJsonObject> ConfigObject;
		const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Content);
		if (!FJsonSerializer::Deserialize(Reader, ConfigObject) || !ConfigObject.IsValid())
		{
			OutErrorMessage = FString::Printf(TEXT("The Versity CLI config at %s is not valid JSON."), *ConfigFilePath);
			return false;
		}

		ConfigObject->TryGetStringField(TEXT("server"), OutServerUrl);
		ConfigObject->TryGetStringField(TEXT("token"), OutToken);
		OutServerUrl.TrimStartAndEndInline();
		OutToken.TrimStartAndEndInline();
		return true;
	}

	FString ReadProjectId(const FString& ProjectFilePath)
	{
		TArray<FString> Lines;
		if (!FFileHelper::LoadFileToStringArray(Lines, *ProjectFilePath))
		{
			return FString();
		}
		for (const FString& Line : Lines)
		{
			const FString TrimmedLine = Line.TrimStartAndEnd();
			if (!TrimmedLine.IsEmpty())
			{
				return TrimmedLine;
			}
		}
		return FString();
	}
}

FString VersityConnectionSettings::GetCliConfigFilePath()
{
	const FString ConfigDirectory = GetUserConfigDirectory();
	return ConfigDirectory.IsEmpty() ? FString() : FPaths::Combine(ConfigDirectory, TEXT("versity"), TEXT("config.json"));
}

FString VersityConnectionSettings::FindProjectFilePath(const FString& StartDirectory)
{
	FString Directory = FPaths::ConvertRelativePathToFull(StartDirectory);
	FPaths::NormalizeDirectoryName(Directory);

	for (int32 Depth = 0; Depth < MaxParentDirectoriesToSearch && !Directory.IsEmpty(); ++Depth)
	{
		const FString Candidate = FPaths::Combine(Directory, TEXT(".versity"), TEXT("project"));
		if (FPaths::FileExists(Candidate))
		{
			return Candidate;
		}

		const FString ParentDirectory = FPaths::GetPath(Directory);
		if (ParentDirectory == Directory)
		{
			break;
		}
		Directory = ParentDirectory;
	}
	return FString();
}

FVersityConnectionSettingsResult VersityConnectionSettings::Load(const FString& StartDirectory)
{
	FVersityConnectionSettingsResult Result;

	Result.Settings.ProjectFilePath = FindProjectFilePath(StartDirectory);
	if (Result.Settings.ProjectFilePath.IsEmpty())
	{
		Result.ErrorMessage = TEXT("No .versity/project file found in this project or its parent folders. Run `versity git install-hooks --project <id>` at the repository root.");
		return Result;
	}

	Result.Settings.ProjectId = ReadProjectId(Result.Settings.ProjectFilePath);
	if (Result.Settings.ProjectId.IsEmpty())
	{
		Result.ErrorMessage = FString::Printf(TEXT("%s does not contain a project ID."), *Result.Settings.ProjectFilePath);
		return Result;
	}

	FString ConfiguredServerUrl;
	FString ConfiguredToken;
	if (!ReadCliConfig(ConfiguredServerUrl, ConfiguredToken, Result.ErrorMessage))
	{
		return Result;
	}

	Result.Settings.ServerUrl = FirstNonEmpty({ ReadEnvironmentVariable(TEXT("VERSITY_SERVER")), ConfiguredServerUrl, FString(DefaultServerUrl) });
	Result.Settings.Token = FirstNonEmpty({ ReadEnvironmentVariable(TEXT("VERSITY_TOKEN")), ConfiguredToken });
	if (Result.Settings.Token.IsEmpty())
	{
		Result.ErrorMessage = TEXT("Not logged in to Versity. Run `versity login` or set VERSITY_TOKEN.");
		return Result;
	}

	Result.bSucceeded = true;
	return Result;
}
