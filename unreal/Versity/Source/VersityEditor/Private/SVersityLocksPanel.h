#pragma once

#include "CoreMinimal.h"
#include "VersityLock.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/Views/SListView.h"

struct FVersityListLocksResult;

/** Lists the active locks of the Versity project that contains the opened Unreal project. */
class SVersityLocksPanel : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SVersityLocksPanel) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs);

private:
	using FLockItem = TSharedPtr<FVersityLock>;

	void RefreshLocks();
	void HandleLocksListed(const FVersityListLocksResult& Result);
	void ShowStatus(const FString& Message, bool bIsError);
	FReply HandleRefreshClicked();
	EActiveTimerReturnType HandleAutoRefreshTimer(double CurrentTime, float DeltaTime);
	TSharedRef<ITableRow> GenerateLockRow(FLockItem Item, const TSharedRef<STableViewBase>& OwnerTable);

	TArray<FLockItem> LockItems;
	TSharedPtr<SListView<FLockItem>> LockListView;
	TSharedPtr<class STextBlock> StatusTextBlock;
	bool bRequestInFlight = false;
};
