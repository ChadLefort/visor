import Foundation
import Testing

@testable import VisorKit

@Test func bashTokenizerHighlightsBuiltinsStringsVariablesAndComments() {
  let command = #"printf "$HOME" # hello"#
  let tokens = CodeTokenizer.tokenize(command, language: "bash")
  let source = command as NSString
  let pairs = tokens.map { ($0.role, source.substring(with: $0.range)) }

  #expect(pairs.contains { $0.0 == .function && $0.1 == "printf" })
  #expect(pairs.contains { $0.0 == .variable && $0.1 == "$HOME" })
  #expect(pairs.contains { $0.0 == .comment && $0.1 == "# hello" })
  #expect(pairs.contains { $0.0 == .string && $0.1 == "\"" })
}

@Test func generalTokenizerHighlightsKeywordsNumbersStringsAndComments() {
  let code = "const count = 42; // answer"
  let tokens = CodeTokenizer.tokenize(code, language: "ts")
  let source = code as NSString
  let pairs = tokens.map { ($0.role, source.substring(with: $0.range)) }

  #expect(pairs.contains { $0.0 == .keyword && $0.1 == "const" })
  #expect(pairs.contains { $0.0 == .number && $0.1 == "42" })
  #expect(pairs.contains { $0.0 == .comment && $0.1 == "// answer" })
}
