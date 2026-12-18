package jstext

import (
	"strings"
	"unicode"
	"unicode/utf16"
)

func space(r rune) bool {
	return unicode.Is(unicode.Zs, r) || strings.ContainsRune("\t\n\v\f\r\u2028\u2029\ufeff", r)
}

func Trim(s string) string {
	return strings.TrimFunc(s, space)
}

func CollapseSpace(s string) string {
	return strings.Join(strings.FieldsFunc(s, space), " ")
}

const TitleLimit = 80

func Title(s string) string {
	s = Trim(s)
	units := utf16.Encode([]rune(s))
	if len(units) <= TitleLimit {
		return s
	}
	return strings.TrimRightFunc(string(utf16.Decode(units[:TitleLimit-1])), space) + "…"
}
