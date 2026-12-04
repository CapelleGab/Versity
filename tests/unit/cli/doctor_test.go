package cli_test

import (
	"testing"

	"github.com/versity/versity/cli"
)

func TestCheckTool(t *testing.T) {
	if check := cli.CheckTool("git"); !check.OK {
		t.Fatalf("expected git to be available: %+v", check)
	}
	if check := cli.CheckTool("versity-command-that-does-not-exist"); check.OK {
		t.Fatalf("expected missing tool check to fail: %+v", check)
	}
}
