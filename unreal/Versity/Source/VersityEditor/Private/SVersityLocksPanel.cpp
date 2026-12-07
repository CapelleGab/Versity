#include "SVersityLocksPanel.h"

#include "Misc/Paths.h"
#include "VersityApiClient.h"
#include "VersityConnectionSettings.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/Text/STextBlock.h"
#include "Widgets/Views/SHeaderRow.h"
#include "Widgets/Views/STableRow.h"

#define LOCTEXT_NAMESPACE "VersityLocksPanel"

namespace
{
	const float AutoRefreshIntervalSeconds = 30.0f;

	const FName PathColumnName(TEXT("Path"));
	const FName OwnerColumnName(TEXT("Owner"));
	const FName AcquiredColumnName(TEXT("Acquired"));
	const FName StateColumnName(TEXT("State"));

	FText FormatLocalTime(const FDateTime& UtcTime)
	{
		if (UtcTime == FDateTime())
		{
			return FText::GetEmpty();
		}
		const FTimespan UtcOffset = FDateTime::Now() - FDateTime::UtcNow();
		return FText::FromString((UtcTime + UtcOffset).ToString(TEXT("%Y-%m-%d %H:%M")));
	}

	class SVersityLockRow : public SMultiColumnTableRow<TSharedPtr<FVersityLock>>
	{
	public:
		SLATE_BEGIN_ARGS(SVersityLockRow) {}
		SLATE_END_ARGS()

		void Construct(const FArguments& InArgs, const TSharedRef<STableViewBase>& OwnerTable, TSharedPtr<FVersityLock> InLock)
		{
			Lock = InLock;
			SMultiColumnTableRow<TSharedPtr<FVersityLock>>::Construct(FSuperRowType::FArguments(), OwnerTable);
		}

		virtual TSharedRef<SWidget> GenerateWidgetForColumn(const FName& ColumnName) override
		{
			FText CellText;
			if (ColumnName == PathColumnName)
			{
				CellText = FText::FromString(Lock->Path);
			}
			else if (ColumnName == OwnerColumnName)
			{
				CellText = FText::FromString(Lock->GetOwnerLabel());
			}
			else if (ColumnName == AcquiredColumnName)
			{
				CellText = FormatLocalTime(Lock->AcquiredAt);
			}
			else if (ColumnName == StateColumnName)
			{
				CellText = Lock->bStale ? LOCTEXT("StaleLockState", "Stale") : LOCTEXT("ActiveLockState", "Active");
			}

			return SNew(STextBlock)
				.Text(CellText)
				.ToolTipText(CellText);
		}

	private:
		TSharedPtr<FVersityLock> Lock;
	};
}

void SVersityLocksPanel::Construct(const FArguments& InArgs)
{
	ChildSlot
	[
		SNew(SVerticalBox)
		+ SVerticalBox::Slot()
		.AutoHeight()
		.Padding(4.0f)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot()
			.AutoWidth()
			[
				SNew(SButton)
				.Text(LOCTEXT("RefreshButton", "Refresh"))
				.OnClicked(this, &SVersityLocksPanel::HandleRefreshClicked)
				.IsEnabled_Lambda([this]() { return !bRequestInFlight; })
			]
			+ SHorizontalBox::Slot()
			.FillWidth(1.0f)
			.VAlign(VAlign_Center)
			.Padding(8.0f, 0.0f)
			[
				SAssignNew(StatusTextBlock, STextBlock)
				.AutoWrapText(true)
			]
		]
		+ SVerticalBox::Slot()
		.FillHeight(1.0f)
		[
			SAssignNew(LockListView, SListView<FLockItem>)
			.ListItemsSource(&LockItems)
			.OnGenerateRow(this, &SVersityLocksPanel::GenerateLockRow)
			.SelectionMode(ESelectionMode::Single)
			.HeaderRow
			(
				SNew(SHeaderRow)
				+ SHeaderRow::Column(PathColumnName).DefaultLabel(LOCTEXT("PathColumn", "Asset")).FillWidth(0.5f)
				+ SHeaderRow::Column(OwnerColumnName).DefaultLabel(LOCTEXT("OwnerColumn", "Locked by")).FillWidth(0.2f)
				+ SHeaderRow::Column(AcquiredColumnName).DefaultLabel(LOCTEXT("AcquiredColumn", "Since")).FillWidth(0.2f)
				+ SHeaderRow::Column(StateColumnName).DefaultLabel(LOCTEXT("StateColumn", "State")).FillWidth(0.1f)
			)
		]
	];

	RegisterActiveTimer(AutoRefreshIntervalSeconds, FWidgetActiveTimerDelegate::CreateSP(this, &SVersityLocksPanel::HandleAutoRefreshTimer));
	RefreshLocks();
}

void SVersityLocksPanel::RefreshLocks()
{
	if (bRequestInFlight)
	{
		return;
	}

	// Settings are reloaded on every refresh so that `versity login` or a new .versity/project is picked up without restarting.
	const FVersityConnectionSettingsResult SettingsResult = VersityConnectionSettings::Load(FPaths::ProjectDir());
	if (!SettingsResult.bSucceeded)
	{
		LockItems.Reset();
		LockListView->RequestListRefresh();
		ShowStatus(SettingsResult.ErrorMessage, true);
		return;
	}

	bRequestInFlight = true;
	ShowStatus(FString::Printf(TEXT("Loading locks from %s..."), *SettingsResult.Settings.ServerUrl), false);

	const TWeakPtr<SVersityLocksPanel> WeakPanel = SharedThis(this);
	FVersityApiClient(SettingsResult.Settings).ListLocks([WeakPanel](const FVersityListLocksResult& Result)
	{
		if (const TSharedPtr<SVersityLocksPanel> Panel = WeakPanel.Pin())
		{
			Panel->HandleLocksListed(Result);
		}
	});
}

void SVersityLocksPanel::HandleLocksListed(const FVersityListLocksResult& Result)
{
	bRequestInFlight = false;
	if (!Result.bSucceeded)
	{
		ShowStatus(Result.ErrorMessage, true);
		return;
	}

	LockItems.Reset(Result.Locks.Num());
	for (const FVersityLock& Lock : Result.Locks)
	{
		LockItems.Add(MakeShared<FVersityLock>(Lock));
	}
	LockItems.Sort([](const FLockItem& Left, const FLockItem& Right) { return Left->Path < Right->Path; });
	LockListView->RequestListRefresh();

	const FString UpdatedAt = FDateTime::Now().ToString(TEXT("%H:%M:%S"));
	ShowStatus(FString::Printf(TEXT("%d locked asset(s), updated at %s."), LockItems.Num(), *UpdatedAt), false);
}

void SVersityLocksPanel::ShowStatus(const FString& Message, bool bIsError)
{
	StatusTextBlock->SetText(FText::FromString(Message));
	StatusTextBlock->SetColorAndOpacity(bIsError ? FSlateColor(FLinearColor(0.9f, 0.3f, 0.3f)) : FSlateColor::UseForeground());
}

FReply SVersityLocksPanel::HandleRefreshClicked()
{
	RefreshLocks();
	return FReply::Handled();
}

EActiveTimerReturnType SVersityLocksPanel::HandleAutoRefreshTimer(double CurrentTime, float DeltaTime)
{
	RefreshLocks();
	return EActiveTimerReturnType::Continue;
}

TSharedRef<ITableRow> SVersityLocksPanel::GenerateLockRow(FLockItem Item, const TSharedRef<STableViewBase>& OwnerTable)
{
	return SNew(SVersityLockRow, OwnerTable, Item);
}

#undef LOCTEXT_NAMESPACE
