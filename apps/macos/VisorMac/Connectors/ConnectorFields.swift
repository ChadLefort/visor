import SwiftUI
import VisorKit

struct ConnectorFields: View {
  let connector: Connector
  let settings: Connector.Settings
  @Binding var draft: Connector.Draft
  @FocusState private var focused: String?

  var body: some View {
    ForEach(connector.fields) { field in
      let words = connector.words(field)
      let prompt =
        connector.keeps(field, at: draft, from: settings) ? "Saved. Paste a new one to replace it." : words.prompt ?? ""

      ConnectorField(
        title: words.title, note: LocalizedStringKey(words.note), prompt: prompt, kind: field.kind,
        text: Binding(get: { draft.text[field.key] ?? "" }, set: { draft.text[field.key] = $0 })
      )
      .focused($focused, equals: field.key)
    }
    .onAppear { focused = (connector.missing(draft, from: settings) ?? connector.fields.first)?.key }
  }
}

private struct ConnectorField: View {
  let title: String
  let note: LocalizedStringKey
  let prompt: String
  let kind: Connector.Field.Kind
  @Binding var text: String

  var body: some View {
    SheetField(label: title) {
      Group {
        switch kind {
        case .text: TextField(title, text: $text, prompt: Text(prompt)).verbatimInput().boardField(mono: true)
        case .secret: SecureField(title, text: $text, prompt: Text(prompt)).verbatimInput().boardField(mono: true)
        case .block:
          TextEditor(text: $text).verbatimInput().frame(height: 96).boardEditor(
            prompt, empty: text.isEmpty, mono: true)
        }
      }
      .accessibilityLabel(title)

      Text(note).font(.desk(.caption)).foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)
    }
  }
}
