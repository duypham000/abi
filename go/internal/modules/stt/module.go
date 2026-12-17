package stt

import (
	"tomo-backend/config"
	"tomo-backend/internal/infrastructure/security"
	"tomo-backend/internal/modules/stt/delivery"
	"tomo-backend/internal/modules/stt/provider"
	"tomo-backend/internal/modules/stt/service"

	"github.com/gin-gonic/gin"
)

type Module struct {
	Service *service.STTService
	Handler *delivery.STTHandler
}

func InitModule(cfg *config.Config) *Module {
	dgClient := provider.NewDeepgramClient(cfg.DeepgramBaseURL, cfg.DeepgramSTTModel, cfg.STTTimeout)
	groqClient := provider.NewGroqClient(cfg.GroqBaseURL, cfg.GroqSTTModel, cfg.STTTimeout)

	svc := service.NewSTTService(service.Config{
		DeepgramClient:  dgClient,
		DeepgramKeys:    cfg.DeepgramAPIKeys,
		GroqClient:      groqClient,
		GroqKeys:        cfg.GroqAPIKeys,
		DefaultCooldown: cfg.STTCooldown,
		MaxUploadMB:     cfg.STTMaxUploadMB,
		RequireAuth:     cfg.STTRequireAuth,
	})
	handler := delivery.NewSTTHandler(svc)

	return &Module{
		Service: svc,
		Handler: handler,
	}
}

func (m *Module) RegisterRoutes(rg *gin.RouterGroup, jwtManager *security.JWTManager) {
	sttGroup := rg.Group("/stt")
	if m.Service.RequireAuth() && jwtManager != nil {
		sttGroup.Use(security.AuthMiddleware(jwtManager))
	}
	{
		sttGroup.GET("/status", m.Handler.Status)
		sttGroup.POST("/transcribe", m.Handler.Transcribe)
	}
}
