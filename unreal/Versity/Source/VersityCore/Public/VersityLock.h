#pragma once

#include "CoreMinimal.h"

/** An active lock as returned by GET /api/v1/projects/:projectId/locks. */
struct VERSITYCORE_API FVersityLock
{
	FString Id;
	FString ProjectId;
	/** Repository-relative path, original casing, '/' separators. */
	FString Path;
	FString OwnerUserId;
	/** May be empty when the server has no display name for the owner. */
	FString OwnerDisplayName;
	FDateTime AcquiredAt;
	FDateTime LastHeartbeatAt;
	/** True when the owner has not sent a heartbeat for a long time; the lock is still held. */
	bool bStale = false;

	const FString& GetOwnerLabel() const
	{
		return OwnerDisplayName.IsEmpty() ? OwnerUserId : OwnerDisplayName;
	}
};
