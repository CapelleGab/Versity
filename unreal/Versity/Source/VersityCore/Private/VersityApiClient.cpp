#include "VersityApiClient.h"

#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "GenericPlatform/GenericPlatformHttp.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
	const float RequestTimeoutSeconds = 15.0f;

	bool ParseLock(const FJsonObject& LockObject, FVersityLock& OutLock)
	{
		if (!LockObject.TryGetStringField(TEXT("id"), OutLock.Id) || !LockObject.TryGetStringField(TEXT("path"), OutLock.Path))
		{
			return false;
		}

		LockObject.TryGetStringField(TEXT("project_id"), OutLock.ProjectId);
		LockObject.TryGetStringField(TEXT("owner_user_id"), OutLock.OwnerUserId);
		LockObject.TryGetStringField(TEXT("owner_display_name"), OutLock.OwnerDisplayName);
		LockObject.TryGetBoolField(TEXT("stale"), OutLock.bStale);

		FString Timestamp;
		if (LockObject.TryGetStringField(TEXT("acquired_at"), Timestamp))
		{
			FDateTime::ParseIso8601(*Timestamp, OutLock.AcquiredAt);
		}
		if (LockObject.TryGetStringField(TEXT("last_heartbeat_at"), Timestamp))
		{
			FDateTime::ParseIso8601(*Timestamp, OutLock.LastHeartbeatAt);
		}
		return true;
	}
}

FVersityApiClient::FVersityApiClient(const FVersityConnectionSettings& InSettings)
	: Settings(InSettings)
{
}

FString FVersityApiClient::BuildUrl(const FString& RoutePath) const
{
	FString BaseUrl = Settings.ServerUrl;
	BaseUrl.RemoveFromEnd(TEXT("/"));
	return BaseUrl + RoutePath;
}

void FVersityApiClient::ListLocks(FOnVersityLocksListed OnCompleted) const
{
	const FString RoutePath = FString::Printf(TEXT("/api/v1/projects/%s/locks"), *FGenericPlatformHttp::UrlEncode(Settings.ProjectId));
	const FString Url = BuildUrl(RoutePath);

	const TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(Url);
	Request->SetVerb(TEXT("GET"));
	Request->SetHeader(TEXT("Accept"), TEXT("application/json"));
	Request->SetHeader(TEXT("Authorization"), FString::Printf(TEXT("Bearer %s"), *Settings.Token));
	Request->SetTimeout(RequestTimeoutSeconds);
	Request->OnProcessRequestComplete().BindLambda(
		[OnCompleted, ServerUrl = Settings.ServerUrl](FHttpRequestPtr, FHttpResponsePtr Response, bool bConnectedSuccessfully)
		{
			FVersityListLocksResult Result;
			if (!bConnectedSuccessfully || !Response.IsValid())
			{
				Result.ErrorMessage = FString::Printf(TEXT("Could not reach the Versity server at %s."), *ServerUrl);
				OnCompleted(Result);
				return;
			}

			Result.HttpStatus = Response->GetResponseCode();
			const FString Body = Response->GetContentAsString();
			if (Result.HttpStatus != 200)
			{
				const FString ServerMessage = ParseErrorMessage(Body);
				Result.ErrorMessage = ServerMessage.IsEmpty()
					? FString::Printf(TEXT("The Versity server answered HTTP %d."), Result.HttpStatus)
					: FString::Printf(TEXT("%s (HTTP %d)"), *ServerMessage, Result.HttpStatus);
				OnCompleted(Result);
				return;
			}

			Result.bSucceeded = ParseLocks(Body, Result.Locks, Result.ErrorMessage);
			OnCompleted(Result);
		});
	Request->ProcessRequest();
}

bool FVersityApiClient::ParseLocks(const FString& ResponseBody, TArray<FVersityLock>& OutLocks, FString& OutErrorMessage)
{
	TArray<TSharedPtr<FJsonValue>> LockValues;
	const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(ResponseBody);
	if (!FJsonSerializer::Deserialize(Reader, LockValues))
	{
		OutErrorMessage = TEXT("The Versity server returned an unexpected locks response.");
		return false;
	}

	OutLocks.Reset(LockValues.Num());
	for (const TSharedPtr<FJsonValue>& LockValue : LockValues)
	{
		const TSharedPtr<FJsonObject>* LockObject = nullptr;
		FVersityLock Lock;
		if (!LockValue.IsValid() || !LockValue->TryGetObject(LockObject) || !ParseLock(**LockObject, Lock))
		{
			OutErrorMessage = TEXT("The Versity server returned a malformed lock.");
			return false;
		}
		OutLocks.Add(MoveTemp(Lock));
	}
	return true;
}

FString FVersityApiClient::ParseErrorMessage(const FString& ResponseBody)
{
	TSharedPtr<FJsonObject> ErrorObject;
	const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(ResponseBody);
	FString Message;
	if (FJsonSerializer::Deserialize(Reader, ErrorObject) && ErrorObject.IsValid())
	{
		ErrorObject->TryGetStringField(TEXT("error"), Message);
	}
	return Message;
}
