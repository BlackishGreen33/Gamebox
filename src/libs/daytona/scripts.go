package daytonascripts

import _ "embed"

//go:embed game-versions.py
var Versions string

//go:embed serve-public-game.py
var PublicGame string
