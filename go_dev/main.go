package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"maps"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/sing3demons/ex/services"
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

	validator := services.NewTokenValidator(os.Getenv("WELL_KNOWN_JWKS_URL"), 15*time.Minute)

	fileHandler := &FileManager{
		basePath:  "uploads",
		validator: validator,
	}
	app.HandleFunc("POST /upload", fileHandler.HandleFileUpload)
	app.HandleFunc("DELETE /images/{id}", fileHandler.DeleteFileHandler)

	app.HandleFunc("POST /xxx", fileUploadHandler)

	// Serve static files from uploads directory
	app.Handle("/images/", http.StripPrefix("/images/", http.FileServer(http.Dir("./uploads"))))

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

func createFile(filename string) (*os.File, error) {
	// Create an uploads directory if it doesn’t exist
	if _, err := os.Stat("uploads"); os.IsNotExist(err) {
		os.Mkdir("uploads", 0755)
	}

	// Build the file path and create it
	dst, err := os.Create(filepath.Join("uploads", filename))
	if err != nil {
		return nil, err
	}

	return dst, nil
}
func isValidFileType(file []byte) bool {
	fileType := http.DetectContentType(file)
	return strings.HasPrefix(fileType, "image/") // Only allow images
}

type FileManager struct {
	basePath  string
	validator *services.TokenValidator
}

func (fm *FileManager) SaveFile(fileName string, data []byte) (string, error) {
	// Ensure the base path exists
	if _, err := os.Stat(fm.basePath); os.IsNotExist(err) {
		os.MkdirAll(fm.basePath, 0755)
	}

	filePath := filepath.Join(fm.basePath, fileName)
	err := os.WriteFile(filePath, data, 0644)
	if err != nil {
		return "", err
	}
	return filePath, nil
}

func (fm *FileManager) GetFilePath(fileName string) string {
	return filepath.Join(fm.basePath, fileName)
}

func (fm *FileManager) DeleteFile(fileName string) error {
	filePath := filepath.Join(fm.basePath, fileName)
	return os.Remove(filePath)
}

type RespFile struct {
	ID   string `json:"id,omitempty"`
	Href string `json:"href,omitempty"`
}
type Response struct {
	w http.ResponseWriter

	Error string `json:"error,omitempty"`
	Data  any    `json:"data,omitempty"`
}

func (fm *FileManager) HandleFileUpload(w http.ResponseWriter, r *http.Request) {
	resp := Response{w: w}

	token, err := fm.validator.ValidateToken(strings.Split(r.Header.Get("Authorization"), "Bearer ")[1])
	if err != nil {
		resp.JSONResponse(http.StatusUnauthorized, map[string]string{
			"error": err.Error(),
		})
		return
	}

	fmt.Println("TOKEN:", token.Claims)
	// to map[string]any

	claimsMap := make(map[string]any)
	if mapClaims, ok := token.Claims.(jwt.MapClaims); ok {
		maps.Copy(claimsMap, mapClaims)
	}
	fmt.Println("CLAIMS MAP:", claimsMap)
	sub, ok := claimsMap["sub"].(string)
	if !ok {
		resp.JSONResponse(http.StatusUnauthorized, map[string]string{
			"error": "invalid token claims",
		})
		return
	}

	fmt.Println("SUB:", sub)

	// [Existing code here]
	r.ParseMultipartForm(10 << 20)
	fileName := r.FormValue("id")
	if fileName == "" {
		resp.JSONResponse(http.StatusBadRequest, map[string]string{
			"error": "Filename is required",
		})
		return
	}
	if sub != fileName {
		resp.JSONResponse(http.StatusUnauthorized, map[string]string{
			"error": "unauthorized to upload this file",
		})
		return
	}

	// Retrieve the file from form data
	file, handler, err := r.FormFile("file")
	if err != nil {
		resp.JSONResponse(http.StatusBadRequest, map[string]string{
			"error": err.Error(),
		})
		return
	}
	defer file.Close()

	// Read the file into a byte slice to validate its type
	fileBytes, err := io.ReadAll(file)
	if err != nil {
		resp.JSONResponse(http.StatusBadRequest, map[string]string{
			"error": "Invalid file",
		})
		return
	}

	if !isValidFileType(fileBytes) {
		resp.JSONResponse(http.StatusUnsupportedMediaType, map[string]string{
			"error": "Invalid file type",
		})
		return
	}

	ext := filepath.Ext(handler.Filename)
	fmt.Println("EXT:", ext)

	savedFilePath, err := fm.SaveFile(fileName+ext, fileBytes)
	if err != nil {
		resp.JSONResponse(http.StatusInternalServerError, map[string]string{
			"error": err.Error(),
		})
		return
	}

	host := os.Getenv("HOST")
	if host == "" {
		host = r.Host
	}

	// check start with http or https
	if !strings.HasPrefix(host, "http://") && !strings.HasPrefix(host, "https://") {
		protocol := "http://"
		if r.TLS != nil {
			protocol = "https://"
		}
		host = protocol + host
	}

	resp.JSONResponse(http.StatusOK, RespFile{
		ID:   fileName,
		Href: host + "/images/" + filepath.Base(savedFilePath),
	})
}

// DELETE /images/{id}
func (fm *FileManager) DeleteFileHandler(w http.ResponseWriter, r *http.Request) {
	resp := Response{w: w}
	id := r.PathValue("id")
	err := fm.DeleteFile(id)

	if err != nil {
		resp.JSONResponse(http.StatusInternalServerError, map[string]string{
			"error": err.Error(),
		})
		return
	}

	resp.JSONResponse(http.StatusOK, map[string]string{
		"message": "success",
	})
}

func fileUploadHandler(w http.ResponseWriter, r *http.Request) {
	// [Existing code here]
	r.ParseMultipartForm(10 << 20)
	fileName := r.FormValue("filename")
	if fileName == "" {
		http.Error(w, "Filename is required", http.StatusBadRequest)
		return
	}

	// Retrieve the file from form data
	file, handler, err := r.FormFile("file")
	if err != nil {
		http.Error(w, "Error retrieving the file", http.StatusBadRequest)
		return
	}
	defer file.Close()

	// Read the file into a byte slice to validate its type
	fileBytes, err := io.ReadAll(file)
	if err != nil {
		http.Error(w, "Invalid file", http.StatusBadRequest)
		return
	}

	if !isValidFileType(fileBytes) {
		http.Error(w, "Invalid file type", http.StatusUnsupportedMediaType)
		return
	}

	ext := filepath.Ext(handler.Filename) // เช่น .png
	fmt.Println("EXT:", ext)

	dst, err := createFile(fileName + ext)
	if err != nil {
		http.Error(w, "Error saving the file", http.StatusInternalServerError)
		return
	}
	defer dst.Close()

	// Write the file bytes to the destination file
	if _, err := dst.Write(fileBytes); err != nil {
		http.Error(w, "Error saving the file", http.StatusInternalServerError)
		return
	}
	host := r.Host

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{
		"href": host + "/images/" + fileName + ext,
	})
}

func (r *Response) JSONResponse(status int, data interface{}) {
	r.w.Header().Set("Content-Type", "application/json")
	r.w.WriteHeader(status)

	r.Data = data

	json.NewEncoder(r.w).Encode(r.Data)
}
