package acl_test

import (
	"maps"
	"slices"
	"testing"

	"github.com/davcs86/homelab-tenant-kit/go/acl"

	aclfiles "github.com/davcs86/trackstand/api/acl"
)

func loadRoles(t *testing.T) acl.RoleSet {
	t.Helper()
	roles, err := acl.LoadRoles(aclfiles.FS, "roles.yaml")
	if err != nil {
		t.Fatal(err)
	}
	return roles
}

func TestRolesAreRiderAndAdmin(t *testing.T) {
	got := slices.Sorted(maps.Keys(loadRoles(t).Roles()))
	if want := []string{"admin", "rider"}; !slices.Equal(got, want) {
		t.Fatalf("roles %v, want %v", got, want)
	}
}

func TestRiderPermissions(t *testing.T) {
	got := slices.Sorted(slices.Values(loadRoles(t).Roles()["rider"]))
	want := []string{"profile:write", "ride:read", "ride:write", "share:write"}
	if !slices.Equal(got, want) {
		t.Fatalf("rider holds %v, want exactly %v", got, want)
	}
}

// An admin administers accounts and never reads rides (design § 1).
func TestAdminHoldsOnlyTheKitUserPermissions(t *testing.T) {
	got := slices.Sorted(slices.Values(loadRoles(t).Roles()["admin"]))
	want := []string{"tenantkit_users:manage", "tenantkit_users:read"}
	if !slices.Equal(got, want) {
		t.Fatalf("admin holds %v, want exactly %v", got, want)
	}
}
