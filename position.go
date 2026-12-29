package main

import (
	"errors"
	"math"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// Unity writes x,y,z and a rotation quaternion. Older filenames join z
// (always two decimals) and rx without an underscore.
const number = `([+-]?\d+(?:[.,]\d+)?)`
const sep = `\s*[,;]\s*`

const prefix = `(?i)^\d{4}-\d\d-\d\d(?:\[\d\d-\d\d(?:-\d\d)?\]|_\d\d-\d\d-\d\d)[ _]*` + number + sep + number + sep

// Recent clients append another decimal after qw, e.g. "_15.15 (0).png".
// Keep it out of the seven position and rotation captures.
const suffix = `(?:_\d+(?:[.,]\d+)?)?[ _]*(?:\(\d+\))?\.png$`
const rotation = number + sep + number + sep + number + sep + number + suffix

var filenameRE = regexp.MustCompile(prefix + number + `[ _]+` + rotation)
var joinedRE = regexp.MustCompile(prefix + `([+-]?\d+[.,]\d{2})` + rotation)

type Position struct {
	X     float64
	Y     float64
	Z     float64
	Angle float64
}

func parsePosition(name string) (Position, error) {
	var p Position
	parts := filenameRE.FindStringSubmatch(filepath.Base(name))
	if parts == nil {
		parts = joinedRE.FindStringSubmatch(filepath.Base(name))
	}
	if parts == nil {
		return p, errors.New("В имени файла нет координат EFT. Используй скриншот, сделанный самой игрой.")
	}
	var v [7]float64
	for i, s := range parts[1:] {
		n, err := strconv.ParseFloat(strings.ReplaceAll(s, ",", "."), 64)
		if err != nil {
			return p, errors.New("Некорректное число в имени файла")
		}
		v[i] = n
	}
	x, y, z, w := v[3], v[4], v[5], v[6]
	norm := x*x + y*y + z*z + w*w
	if math.Abs(norm-1) > .05 {
		return p, errors.New("Не удалось определить направление камеры")
	}
	// Horizontal projection of the camera's forward vector, +Z is up on our map.
	yaw := math.Atan2(2*(w*y+x*z), norm-2*(x*x+y*y)) * 180 / math.Pi
	return Position{v[0], v[1], v[2], math.Mod(yaw+360, 360)}, nil
}
