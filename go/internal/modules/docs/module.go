package docs

import (
	"tomo-backend/internal/infrastructure/security"
	"tomo-backend/internal/modules/docs/delivery"
	"tomo-backend/internal/modules/docs/domain"
	"tomo-backend/internal/modules/docs/repository"
	"tomo-backend/internal/modules/docs/service"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Module struct {
	DocRepo       repository.DocRepository
	CanvasRepo    repository.CanvasRepository
	FolderRepo    repository.FolderRepository
	NodeRepo      repository.NodeRepository
	RevRepo       repository.RevisionRepository
	YjsRepo       repository.YjsRepository
	DocsService   service.DocsService
	CanvasService service.CanvasService
	FolderService service.FolderService
	NodeService   service.NodeService
	YjsService    service.YjsService
	DocsHandler   *delivery.DocsHandler
	CanvasHandler *delivery.CanvasHandler
	FolderHandler *delivery.FolderHandler
	NodeHandler   *delivery.NodeHandler
	YjsHandler    *delivery.YjsHandler
}

func InitModule(db *gorm.DB, yjsSecret string, wsURL ...string) *Module {
	// Auto migrate entities
	_ = db.AutoMigrate(&domain.Doc{}, &domain.Canvas{}, &domain.Folder{}, &domain.Node{}, &domain.DocRevision{}, &domain.YjsUpdate{})
	_ = service.MigrateLegacyToNodes(db)

	docRepo := repository.NewDocRepository(db)
	canvasRepo := repository.NewCanvasRepository(db)
	folderRepo := repository.NewFolderRepository(db)
	nodeRepo := repository.NewNodeRepository(db)
	revRepo := repository.NewRevisionRepository(db)
	yjsRepo := repository.NewYjsRepository(db)

	nodeService := service.NewNodeService(nodeRepo)
	docsService := service.NewDocsService(docRepo, revRepo)
	docsService.SetNodeService(nodeService)
	canvasService := service.NewCanvasService(canvasRepo)
	canvasService.SetNodeService(nodeService)
	folderService := service.NewFolderService(folderRepo)
	folderService.SetNodeService(nodeService)
	yjsService := service.NewYjsService(docRepo, yjsRepo, revRepo, yjsSecret, wsURL...)
	yjsService.SetCanvasRepo(canvasRepo)

	docsHandler := delivery.NewDocsHandler(docsService)
	canvasHandler := delivery.NewCanvasHandler(canvasService)
	folderHandler := delivery.NewFolderHandler(folderService)
	nodeHandler := delivery.NewNodeHandler(nodeService)
	yjsHandler := delivery.NewYjsHandler(yjsService)

	return &Module{
		DocRepo:       docRepo,
		CanvasRepo:    canvasRepo,
		FolderRepo:    folderRepo,
		NodeRepo:      nodeRepo,
		RevRepo:       revRepo,
		YjsRepo:       yjsRepo,
		DocsService:   docsService,
		CanvasService: canvasService,
		FolderService: folderService,
		NodeService:   nodeService,
		YjsService:    yjsService,
		DocsHandler:   docsHandler,
		CanvasHandler: canvasHandler,
		FolderHandler: folderHandler,
		NodeHandler:   nodeHandler,
		YjsHandler:    yjsHandler,
	}
}

func (m *Module) RegisterRoutes(router *gin.RouterGroup, jwtManager *security.JWTManager) {
	// Docs endpoints
	docsGroup := router.Group("/docs")
	{
		// Public or slug read
		docsGroup.GET("/slug/:slug", m.DocsHandler.GetDocBySlug)

		// Authenticated Docs routes
		protected := docsGroup.Group("")
		protected.Use(security.AuthMiddleware(jwtManager))
		{
			protected.POST("", m.DocsHandler.CreateDoc)
			protected.POST("/batch/move", m.DocsHandler.BatchMoveDocs)
			protected.POST("/batch/delete", m.DocsHandler.BatchDeleteDocs)
			protected.POST("/sync-from-git", m.DocsHandler.SyncFromGit)
			protected.POST("/sync/push", m.DocsHandler.SyncPushLocal)
			protected.GET("/sync/pull", m.DocsHandler.SyncPullRemote)
			protected.GET("", m.DocsHandler.ListDocs)
			protected.GET("/list", m.DocsHandler.ListDocs)
			protected.GET("/lazy", m.DocsHandler.ListDocs)
			protected.GET("/search", m.DocsHandler.ListDocs)
			protected.GET("/tree", m.DocsHandler.GetDocTree)
			protected.GET("/:id", m.DocsHandler.GetDocByID)
			protected.PUT("/:id", m.DocsHandler.UpdateDoc)
			protected.DELETE("/:id", m.DocsHandler.DeleteDoc)
			protected.GET("/:id/revisions", m.DocsHandler.GetRevisions)
		}
	}

	// Canvas endpoints
	canvasGroup := router.Group("/canvas")
	canvasGroup.Use(security.AuthMiddleware(jwtManager))
	{
		canvasGroup.POST("", m.CanvasHandler.CreateCanvas)
		canvasGroup.POST("/batch/metadata", m.CanvasHandler.BatchUpdateMetadata)
		canvasGroup.POST("/batch/delete", m.CanvasHandler.BatchDeleteCanvases)
		canvasGroup.GET("", m.CanvasHandler.ListCanvases)
		canvasGroup.GET("/list", m.CanvasHandler.ListCanvases)
		canvasGroup.GET("/search", m.CanvasHandler.ListCanvases)
		canvasGroup.GET("/:id", m.CanvasHandler.GetCanvasByID)
		canvasGroup.PUT("/:id", m.CanvasHandler.UpdateCanvas)
		canvasGroup.DELETE("/:id", m.CanvasHandler.DeleteCanvas)
	}

	// Unified Nodes endpoints
	nodesGroup := router.Group("/nodes")
	nodesGroup.Use(security.AuthMiddleware(jwtManager))
	{
		nodesGroup.GET("", m.NodeHandler.ListNodes)
		nodesGroup.GET("/tree", m.NodeHandler.GetNodeTree)
		nodesGroup.POST("", m.NodeHandler.CreateNode)
		nodesGroup.POST("/sync", m.NodeHandler.SyncNodes)
		nodesGroup.POST("/batch/move", m.NodeHandler.BatchMoveNodes)
		nodesGroup.POST("/batch/delete", m.NodeHandler.BatchDeleteNodes)
		nodesGroup.GET("/:id", m.NodeHandler.GetNodeByID)
		nodesGroup.PUT("/:id", m.NodeHandler.UpdateNode)
		nodesGroup.DELETE("/:id", m.NodeHandler.DeleteNode)
	}

	// Folders endpoints
	foldersGroup := router.Group("/folders")
	foldersGroup.Use(security.AuthMiddleware(jwtManager))
	{
		foldersGroup.GET("", m.FolderHandler.ListFolders)
		foldersGroup.POST("/sync", m.FolderHandler.SyncFolders)
		foldersGroup.DELETE("/:id", m.FolderHandler.DeleteFolderForever)
	}

	// Yjs Real-time Collaboration & Storage endpoints
	yjsGroup := router.Group("/yjs")
	{
		// Yjs Token & Perm
		yjsGroup.GET("/auth/perm", m.YjsHandler.CheckPermission)
		yjsGroup.GET("/auth/perm/:room/:userid", m.YjsHandler.CheckPermCallback)

		// Internal endpoints for tomo-node integration (binary protocol)
		internalGroup := yjsGroup.Group("/internal")
		{
			// Binary snapshot endpoints (javaStorage.js protocol)
			internalGroup.GET("/docs/:docId/snapshot", m.YjsHandler.GetInternalSnapshot)
			internalGroup.PUT("/docs/:docId/snapshot", m.YjsHandler.PutInternalSnapshot)
			internalGroup.GET("/docs/:docId/state-vector", m.YjsHandler.GetInternalStateVector)
			// Canvas binary snapshot endpoints
			internalGroup.GET("/canvases/:docId/snapshot", m.YjsHandler.GetInternalCanvasSnapshot)
			internalGroup.PUT("/canvases/:docId/snapshot", m.YjsHandler.PutInternalCanvasSnapshot)
			internalGroup.GET("/canvases/:docId/state-vector", m.YjsHandler.GetInternalCanvasStateVector)
			// JSON endpoints (revisions, meta)
			internalGroup.POST("/docs/:docId/snapshot", m.YjsHandler.SaveSnapshot)
			internalGroup.GET("/docs/:docId/revisions/head", m.YjsHandler.GetRevisionHead)
			internalGroup.POST("/docs/:docId/revisions", m.YjsHandler.AppendInternalRevision)
			internalGroup.GET("/docs/:docId/revisions/:revisionId/chain", m.YjsHandler.GetRevisionChain)
			internalGroup.POST("/docs/:docId/meta", m.YjsHandler.UpdateDocMeta)
		}

		protectedYjs := yjsGroup.Group("")
		protectedYjs.Use(security.AuthMiddleware(jwtManager))
		{
			protectedYjs.POST("/auth/token", m.YjsHandler.GenerateToken)
			protectedYjs.GET("/auth/token", m.YjsHandler.GenerateToken)
			protectedYjs.POST("/token", m.YjsHandler.GenerateToken)
			protectedYjs.GET("/token", m.YjsHandler.GenerateToken)
			protectedYjs.POST("/storage/doc/:docId/update", m.YjsHandler.SaveUpdate)
			protectedYjs.POST("/storage/doc/:docId/snapshot", m.YjsHandler.SaveSnapshot)
			protectedYjs.GET("/storage/doc/:docId/snapshot", m.YjsHandler.GetSnapshot)
			protectedYjs.GET("/revision/:docId/reconstruct", m.YjsHandler.ReconstructDocument)
		}
	}
}
