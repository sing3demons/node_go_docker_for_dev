package main

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"
)

var (
	buildcommit = "dev"
	buildtime   = time.Now().String()
)

func main() {
	app := http.NewServeMux()

	app.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("Hello, World!"))
	})

	app.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("OK"))
	})

	app.HandleFunc("/x", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		// content-type application/json
		w.Header().Set("Content-Type", "application/json")

		err := json.NewEncoder(w).Encode(map[string]any{
			"buildcommit": buildcommit,
			"buildtime":   buildtime,
		})

		if err != nil {
			log.Printf("Error encoding JSON response: %v", err)
			// If encoding fails, send an internal server error response
			http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		}
	})

	// Start HTTP server
	httpPort := os.Getenv("PORT")
	if httpPort == "" {
		httpPort = "8080"
	}

	httpServer := &http.Server{
		Addr:    ":" + httpPort,
		Handler: app,
	}

	// HTTP Server startup
	go func() {
		log.Printf("---Starting HTTP server on port %s---", httpPort)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("HTTP Server failed: %v", err)
		}
	}()

	// Graceful shutdown implementation
	// Wait for interrupt signal
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Println("---Start Graceful shutdown---")

	// Create context with timeout for graceful shutdown operations
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer shutdownCancel()

	wg := sync.WaitGroup{}
	wg.Add(1)
	go func() {
		log.Println("Shutting down HTTP server...")
		httpServer.Shutdown(shutdownCtx)
		log.Println("HTTP server stopped")
		wg.Done()
	}()

	wg.Wait()
	log.Println("All servers closed successfully")

	// Other dependencies shutdown list
	shutDownList := []any{}
	// Repository
	repositoryMap := map[string]any{}
	// repositoryMap["sqlite"] = repo
	shutDownList = append(shutDownList, repositoryMap)
	// Shutdown other dependencies
	log.Println("Shutting down other dependencies...")
	<-shutdownService(&shutDownList)
	log.Println("All Dependencies closed successfully")

	log.Println("---Graceful shutdown completed---")
	os.Exit(0)
}

func shutdownService(shutDownList *[]any) <-chan struct{} {
	blockExitChannel := make(chan struct{})
	// Use WaitGroup to shut down server and database concurrently
	wg := sync.WaitGroup{}
	for i := range *shutDownList {
		serviceMap := (*shutDownList)[i].(map[string]any)
		for k, v := range serviceMap {
			wg.Add(1)
			go func(key string, closer interface{}) {
				defer wg.Done()
				time.Sleep(1 * time.Second)
				if c, ok := closer.(io.Closer); ok {
					if err := c.Close(); err != nil {
						log.Printf("Error closing service %s: %v", key, err)
					}
					log.Printf("%s closed successfully", key)
				}
			}(k, v)
		}
	}

	wg.Wait()
	close(blockExitChannel)
	return blockExitChannel
}

type HandleFunc func(w http.ResponseWriter, r *http.Request)

type Middleware func(HandleFunc) HandleFunc

func preHandle(final HandleFunc, middlewares ...Middleware) HandleFunc {
	if final == nil {
		panic("no final handler")
		// Or return a default handler.
	}
	// Execute the middleware in the same order and return the final func.
	// This is a confusing and tricky construct :)
	// We need to use the reverse order since we are chaining inwards.
	for i := len(middlewares) - 1; i >= 0; i-- {
		final = middlewares[i](final) // mw1(mw2(mw3(final)))
	}
	return final
}
