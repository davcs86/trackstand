// Package listeners holds trackstand's own listeners, which serve starts after migrations beside the kit's.
package listeners

import (
	"github.com/davcs86/homelab-tenant-kit/go/app"

	"github.com/davcs86/trackstand/api/internal/service"
)

// List returns the listeners serve starts: their names and ports must equal tenantkit.yaml's listeners, or serve
// refuses to start. Each sets Handler (HTTP) or Serve (any other protocol), not both.
func List(svc *service.Service, d app.Deps) ([]app.Listener, error) {
	return nil, nil
}
