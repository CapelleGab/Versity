#include "Framework/Application/SlateApplication.h"
#include "Framework/Docking/TabManager.h"
#include "Modules/ModuleManager.h"
#include "SVersityLocksPanel.h"
#include "Widgets/Docking/SDockTab.h"
#include "WorkspaceMenuStructure.h"
#include "WorkspaceMenuStructureModule.h"

#define LOCTEXT_NAMESPACE "VersityEditor"

namespace
{
	const FName VersityLocksTabName(TEXT("VersityLocks"));
}

class FVersityEditorModule : public IModuleInterface
{
public:
	virtual void StartupModule() override
	{
		FGlobalTabmanager::Get()->RegisterNomadTabSpawner(VersityLocksTabName, FOnSpawnTab::CreateRaw(this, &FVersityEditorModule::SpawnLocksTab))
			.SetDisplayName(LOCTEXT("LocksTabTitle", "Versity Locks"))
			.SetTooltipText(LOCTEXT("LocksTabTooltip", "Shows the assets currently locked in this Versity project."))
			.SetGroup(WorkspaceMenu::GetMenuStructure().GetToolsCategory());
	}

	virtual void ShutdownModule() override
	{
		if (FSlateApplication::IsInitialized())
		{
			FGlobalTabmanager::Get()->UnregisterNomadTabSpawner(VersityLocksTabName);
		}
	}

private:
	TSharedRef<SDockTab> SpawnLocksTab(const FSpawnTabArgs& SpawnTabArgs)
	{
		return SNew(SDockTab)
			.TabRole(ETabRole::NomadTab)
			[
				SNew(SVersityLocksPanel)
			];
	}
};

#undef LOCTEXT_NAMESPACE

IMPLEMENT_MODULE(FVersityEditorModule, VersityEditor)
