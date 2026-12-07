using UnrealBuildTool;

public class VersityEditor : ModuleRules
{
	public VersityEditor(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

		PrivateDependencyModuleNames.AddRange(new string[]
		{
			"Core",
			"CoreUObject",
			"Slate",
			"SlateCore",
			"InputCore",
			"WorkspaceMenuStructure",
			"VersityCore",
		});
	}
}
