# Community 53: go/internal

> 40 nodes · cohesion 0.09

## Key Concepts

- **GithubAccount** (13 connections) — `go/internal/modules/github/domain/account.go`
- **NewGitHubService()** (13 connections) — `go/internal/modules/github/service/github_service.go`
- **CacheManager** (12 connections) — `go/internal/modules/github/service/cache_manager.go`
- **GithubAccountRepository** (10 connections) — `go/internal/modules/github/repository/account_repo.go`
- **RepoLockManager** (8 connections) — `go/internal/modules/github/service/repo_lock_manager.go`
- **newMockAccountRepo()** (7 connections) — `go/internal/modules/github/service/github_service_test.go`
- **TestCheckFileStatus_ThreeWayDetection()** (7 connections) — `go/internal/modules/github/service/github_service_test.go`
- **.readMetadata()** (7 connections) — `go/internal/modules/github/service/cache_manager.go`
- **mockAccountRepo** (7 connections) — `go/internal/modules/github/service/github_service_test.go`
- **sync.Mutex** (6 connections)
- **.Save()** (6 connections) — `go/internal/modules/github/repository/account_repo.go`
- **gormGithubAccountRepo** (6 connections) — `go/internal/modules/github/repository/account_repo.go`
- **TestRepoLockManager_Concurrency()** (5 connections) — `go/internal/modules/github/service/github_service_test.go`
- **.writeMetadata()** (5 connections) — `go/internal/modules/github/service/cache_manager.go`
- **CacheEntry** (4 connections) — `go/internal/modules/github/domain/git_models.go`
- **NewGithubAccountRepository()** (4 connections) — `go/internal/modules/github/repository/account_repo.go`
- **NewRepoLockManager()** (4 connections) — `go/internal/modules/github/service/repo_lock_manager.go`
- **sync.RWMutex** (4 connections)
- **.FindByUserID()** (4 connections) — `go/internal/modules/github/repository/account_repo.go`
- **MetadataFile** (4 connections) — `go/internal/modules/github/service/cache_manager.go`
- **.getLock()** (4 connections) — `go/internal/modules/github/service/repo_lock_manager.go`
- **NewCacheManager()** (3 connections) — `go/internal/modules/github/service/cache_manager.go`
- **.DeleteByUserID()** (3 connections) — `go/internal/modules/github/repository/account_repo.go`
- **.UpdateActiveRepo()** (3 connections) — `go/internal/modules/github/repository/account_repo.go`
- **.FindByUserID()** (3 connections) — `go/internal/modules/github/repository/account_repo.go`
- *... and 15 more nodes in this community*

## Relationships

- [Community 12: go/internal](Community_12-_go-internal.md) (19 shared connections)
- [Community 35: go/internal](Community_35-_go-internal.md) (18 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (3 shared connections)
- [Community 30: go/internal, go/cmd](Community_30-_go-internal,_go-cmd.md) (3 shared connections)
- [Community 21: go/internal](Community_21-_go-internal.md) (2 shared connections)
- [Community 17: go/internal](Community_17-_go-internal.md) (2 shared connections)
- [Community 114: go/internal](Community_114-_go-internal.md) (2 shared connections)
- [Community 34: go/internal](Community_34-_go-internal.md) (2 shared connections)
- [Community 3: go/internal](Community_3-_go-internal.md) (1 shared connections)

## Source Files

- `go/internal/modules/github/domain/account.go`
- `go/internal/modules/github/domain/git_models.go`
- `go/internal/modules/github/repository/account_repo.go`
- `go/internal/modules/github/service/cache_manager.go`
- `go/internal/modules/github/service/github_service.go`
- `go/internal/modules/github/service/github_service_test.go`
- `go/internal/modules/github/service/repo_lock_manager.go`

## Audit Trail

- EXTRACTED: 94 (77%)
- INFERRED: 28 (23%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*