#pragma once

#include "CoreMinimal.h"
#include "VersityConnectionSettings.h"
#include "VersityLock.h"

struct VERSITYCORE_API FVersityListLocksResult
{
	bool bSucceeded = false;
	/** 0 when the server could not be reached. */
	int32 HttpStatus = 0;
	FString ErrorMessage;
	TArray<FVersityLock> Locks;
};

using FOnVersityLocksListed = TFunction<void(const FVersityListLocksResult&)>;

/** Thin asynchronous client for the Versity HTTP API. Callbacks run on the game thread. */
class VERSITYCORE_API FVersityApiClient
{
public:
	explicit FVersityApiClient(const FVersityConnectionSettings& InSettings);

	/** GET /api/v1/projects/:projectId/locks */
	void ListLocks(FOnVersityLocksListed OnCompleted) const;

	const FVersityConnectionSettings& GetSettings() const { return Settings; }

	/** Parses the JSON array returned by the locks route. Exposed for tests. */
	static bool ParseLocks(const FString& ResponseBody, TArray<FVersityLock>& OutLocks, FString& OutErrorMessage);

	/** Extracts the message of an `{ "error": "..." }` body, or returns an empty string. */
	static FString ParseErrorMessage(const FString& ResponseBody);

private:
	FString BuildUrl(const FString& RoutePath) const;

	FVersityConnectionSettings Settings;
};
