import Foundation
import Testing

@testable import VisorKit

struct DevToolsLookTests {
  private let font = Data("font".utf8)

  private func css(_ theme: VisorTheme) -> String { DevToolsLook(theme: theme, font: font).css }

  @Test func codeTakesTheColorsOfTheThemesSyntaxTheme() throws {
    let dark = try #require(VisorTheme.builtIn.first { $0.syntax == "dark-plus" })
    let light = try #require(VisorTheme.builtIn.first { $0.syntax == "github-light" })

    #expect(css(dark).contains("--sys-color-token-keyword: #91bfe4 !important;"))
    #expect(css(dark).contains("--sys-color-token-string: #dcb09e !important;"))
    #expect(css(dark).contains("--sys-color-token-text: #d4d4d4 !important;"))
    #expect(css(light).contains("--sys-color-token-keyword: #a12c37 !important;"))
  }

  @Test func everyBuiltInThemeNamesASyntaxThemeWithColors() {
    for theme in VisorTheme.builtIn {
      #expect(ThemeEditorRules.server.syntaxThemes.contains { $0.id == theme.syntax }, "\(theme.name)")
      #expect(theme.codeTokens["keyword"]?.count == 7, "\(theme.name)")
    }
  }

  @Test func aThemeTheOwnerMadeKeepsItsSurfacesAndTheSyntaxThemeItPicked() throws {
    let json = ##"{"id":"custom-a","name":"A","scheme":"dark","syntax":"nord","palette":{"bg":"#102030"}}"##
    let theme = try JSONDecoder().decode(VisorTheme.self, from: Data(json.utf8))

    #expect(css(theme).contains("--sys-color-cdt-base-container: #102030 !important;"))
    #expect(css(theme).contains("--sys-color-token-keyword: #b2c6d9 !important;"))
  }

  @Test func aThemeWithoutAKnownSyntaxThemeTakesOneOfItsScheme() {
    let theme = VisorTheme(id: "a", name: "A", scheme: "light", syntax: "gone", palette: [:])

    #expect(theme.codeTokens == ThemeEditorRules.server.syntaxThemes.first { $0.scheme == "light" }?.tokens)
  }

  @Test func fixedWidthTextUsesTheFontItCarries() {
    let css = css(.oneDark)

    #expect(css.contains("base64,\(font.base64EncodedString())"))
    #expect(css.contains("--monospace-font-family: 'Visor Mono', monospace !important;"))
    #expect(css.contains("--source-code-font-family: 'Visor Mono', monospace !important;"))
  }
}
