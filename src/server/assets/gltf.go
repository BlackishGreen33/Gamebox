package assets

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"path"
	"regexp"
	"strings"
)

const MaxBytes = 4 << 20
const maxTriangles = 100_000
const maxSafeInteger = 9_007_199_254_740_991

var (
	ErrInvalid = errors.New("invalidAsset")
	ErrLarge   = errors.New("assetTooLarge")
	ErrComplex = errors.New("assetTooComplex")
	safeName   = regexp.MustCompile(`[^\w-]+`)
)

type File struct {
	Path  string
	Bytes []byte
}

type bufferReference struct {
	Buffer *int `json:"buffer"`
}

type document struct {
	Asset struct {
		Version string `json:"version"`
	} `json:"asset"`
	Buffers []struct {
		URI *string `json:"uri"`
	} `json:"buffers"`
	BufferViews []struct {
		bufferReference
		Extensions map[string]json.RawMessage `json:"extensions"`
	} `json:"bufferViews"`
	ExtensionsRequired []string `json:"extensionsRequired"`
	Images             []struct {
		URI        *string `json:"uri"`
		BufferView *int    `json:"bufferView"`
	} `json:"images"`
	Accessors []struct {
		Count *int64 `json:"count"`
	} `json:"accessors"`
	Meshes []struct {
		Primitives []struct {
			Attributes struct {
				Position *int `json:"POSITION"`
			} `json:"attributes"`
			Indices *int `json:"indices"`
			Mode    *int `json:"mode"`
		} `json:"primitives"`
	} `json:"meshes"`
	Nodes []struct {
		Mesh       *int `json:"mesh"`
		Extensions struct {
			Instancing *struct {
				Attributes map[string]int `json:"attributes"`
			} `json:"EXT_mesh_gpu_instancing"`
		} `json:"extensions"`
	} `json:"nodes"`
}

func Parse(name string, data []byte) (File, error) {
	extension := strings.ToLower(path.Ext(name))
	if extension != ".glb" && extension != ".gltf" {
		return File{}, ErrInvalid
	}
	if len(data) > MaxBytes {
		return File{}, ErrLarge
	}
	documentBytes := data
	if extension == ".glb" {
		if len(data) < 20 || string(data[:4]) != "glTF" || binary.LittleEndian.Uint32(data[4:8]) != 2 ||
			int(binary.LittleEndian.Uint32(data[8:12])) != len(data) || string(data[16:20]) != "JSON" {
			return File{}, ErrInvalid
		}
		end := 20 + int(binary.LittleEndian.Uint32(data[12:16]))
		if end > len(data) || end%4 != 0 {
			return File{}, ErrInvalid
		}
		documentBytes = data[20:end]
	}
	var model document
	if json.Unmarshal(documentBytes, &model) != nil || model.Asset.Version != "2.0" || len(model.Meshes) == 0 {
		return File{}, ErrInvalid
	}
	if !model.embedded(extension == ".glb") {
		return File{}, ErrInvalid
	}
	if err := model.checkTriangles(); err != nil {
		return File{}, err
	}
	stem := safeName.ReplaceAllString(name[:len(name)-len(extension)], "-")
	if len(stem) > 56 {
		stem = stem[:56]
	}
	if stem == "" {
		stem = "model"
	}
	checksum := sha256.Sum256(data)
	return File{Path: "assets/" + stem + "-" + hex.EncodeToString(checksum[:10]) + extension, Bytes: data}, nil
}

func (d document) embedded(glb bool) bool {
	hasData := make([]bool, len(d.Buffers))
	fallback := make([]bool, len(d.Buffers))
	for index, buffer := range d.Buffers {
		hasData[index] = buffer.URI != nil && strings.HasPrefix(*buffer.URI, "data:") || buffer.URI == nil && index == 0 && glb
	}
	for _, view := range d.BufferViews {
		if !in(view.Buffer, len(d.Buffers)) {
			return false
		}
		required := false
		for _, codec := range []string{"EXT_meshopt_compression", "KHR_meshopt_compression"} {
			if data := view.Extensions[codec]; data != nil {
				var compressed bufferReference
				if json.Unmarshal(data, &compressed) != nil || !in(compressed.Buffer, len(hasData)) || !hasData[*compressed.Buffer] {
					return false
				}
				for _, extension := range d.ExtensionsRequired {
					required = required || extension == codec
				}
			}
		}
		if !hasData[*view.Buffer] {
			if !required {
				return false
			}
			fallback[*view.Buffer] = true
		}
	}
	for index, buffer := range d.Buffers {
		if !hasData[index] && (buffer.URI != nil || !fallback[index]) {
			return false
		}
	}
	for _, image := range d.Images {
		if image.URI == nil && !in(image.BufferView, len(d.BufferViews)) || image.URI != nil && !strings.HasPrefix(*image.URI, "data:") {
			return false
		}
	}
	return true
}

func in(index *int, size int) bool {
	return index != nil && *index >= 0 && *index < size
}

func (d document) vertices(index *int) (int64, bool) {
	if !in(index, len(d.Accessors)) {
		return 0, false
	}
	count := d.Accessors[*index].Count
	if count == nil || *count < 0 || *count > maxSafeInteger {
		return 0, false
	}
	return *count, true
}

func (d document) checkTriangles() error {
	meshCounts := make([]int64, len(d.Meshes))
	var declared, placed int64
	for index, mesh := range d.Meshes {
		if len(mesh.Primitives) == 0 {
			return ErrInvalid
		}
		for _, primitive := range mesh.Primitives {
			count, ok := d.vertices(primitive.Attributes.Position)
			if !ok {
				return ErrInvalid
			}
			if primitive.Indices != nil {
				count, ok = d.vertices(primitive.Indices)
				if !ok {
					return ErrInvalid
				}
			}
			mode := 4
			if primitive.Mode != nil {
				mode = *primitive.Mode
			}
			switch {
			case mode < 0 || mode > 6:
				return ErrInvalid
			case mode == 4:
				count /= 3
			case mode >= 5:
				count = max(0, count-2)
			default:
				count = 0
			}
			meshCounts[index] = min(maxTriangles+1, meshCounts[index]+count)
			declared = min(maxTriangles+1, declared+count)
		}
	}
	for _, node := range d.Nodes {
		if node.Mesh == nil {
			continue
		}
		if !in(node.Mesh, len(meshCounts)) {
			return ErrInvalid
		}
		triangles, count := meshCounts[*node.Mesh], int64(1)
		if instances := node.Extensions.Instancing; instances != nil {
			if len(instances.Attributes) == 0 {
				return ErrInvalid
			}
			count = 0
			for _, index := range instances.Attributes {
				value, ok := d.vertices(&index)
				if !ok || value == 0 || (count != 0 && value != count) {
					return ErrInvalid
				}
				count = value
			}
		}
		placed = min(maxTriangles+1, placed+triangles*min(count, maxTriangles+1))
	}
	if max(declared, placed) > maxTriangles {
		return ErrComplex
	}
	return nil
}
