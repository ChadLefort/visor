import SwiftUI
import VisorKit

struct ConnectorCard<Content: View>: View {
  let name: String
  let mark: String
  let about: String
  let connection: Connection?
  var facts: [String] = []
  var problem: String?
  @ViewBuilder let content: Content

  var body: some View {
    Section {
      VStack(alignment: .leading, spacing: Space.lg) {
        if let problem {
          Text(problem).font(.system(size: 13)).foregroundStyle(Palette.red).textSelection(.enabled)
        }

        if !facts.isEmpty {
          WrappingRow(spacing: Space.xs) {
            ForEach(facts, id: \.self) { fact in
              Text(fact).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
                .padding(.horizontal, 10).frame(height: 24)
                .overlay { Capsule().strokeBorder(Palette.borderSubtle) }
            }
          }
        }

        content
      }
      .padding(.bottom, Space.sm)
    } header: {
      HStack(spacing: Space.sm) {
        Image(mark).resizable().scaledToFit().frame(width: 20, height: 20).foregroundStyle(Palette.text)
          .accessibilityHidden(true)
        Text(name)
        Spacer(minLength: Space.md)
        status
      }
    } footer: {
      Text(about)
    }
    .settingsSpan()
  }

  @ViewBuilder private var status: some View {
    HStack(spacing: 6) {
      if let connection {
        Circle().fill(connection.state.tint).frame(width: 7, height: 7).accessibilityHidden(true)
        Text(connection.text)
      } else if problem == nil {
        Text("Connected").ghost(label: "Loading \(name)")
      }
    }
    .font(.system(size: 13, weight: .regular))
    .foregroundStyle(Palette.muted)
  }
}

struct ServiceConnector<Extra: View>: View {
  @Environment(AppModel.self) private var app
  @Bindable var form: ConnectorForm
  @ViewBuilder let extra: Extra

  var body: some View {
    let connector = form.connector
    let saved = form.read.value

    ConnectorCard(
      name: connector.name, mark: connector.mark, about: connector.about, connection: saved?.connection,
      facts: saved.map(connector.facts) ?? [], problem: saved?.status?.error ?? form.read.problem
    ) {
      if let saved, form.draft != nil {
        fields(saved)
        extra
        if connector.disconnects(saved) { disconnect }
      } else if form.read.loading {
        GhostRows(label: "Loading \(connector.name)", count: 2)
      }
    }
    .disabled(form.busy)
    .task { await form.load(app) }
  }

  private func fields(_ saved: Connector.Settings) -> some View {
    let fields = form.connector.fields
    let blocks = fields.filter { $0.kind == .block }

    return VStack(alignment: .leading, spacing: Space.lg) {
      if blocks.count < fields.count {
        LazyVGrid(
          columns: [GridItem(.adaptive(minimum: 360), spacing: Space.lg, alignment: .topLeading)],
          alignment: .leading, spacing: Space.lg
        ) {
          ForEach(fields.filter { $0.kind != .block }) { row($0, saved) }
        }
      }

      ForEach(blocks) { row($0, saved) }
    }
  }

  private func row(_ field: Connector.Field, _ saved: Connector.Settings) -> some View {
    let words = form.connector.words(field)
    let kept = field.savedKey.flatMap { saved.values[$0]?.bool } ?? false
    let locked = form.draft?.removing == true && (field.kind != .text || !form.connector.keepsAddress)
    let prompt =
      locked && field.kind != .text
      ? "Removed when you save." : kept ? "Saved. Paste a new one to replace it." : words.prompt ?? ""

    return ConnectorField(
      title: words.title, note: LocalizedStringKey(words.note), prompt: prompt, kind: field.kind,
      text: Binding(get: { form.draft?.text[field.key] ?? "" }, set: { form.draft?.text[field.key] = $0 })
    )
    .disabled(locked)
  }

  private var disconnect: some View {
    let removing = form.draft?.removing == true

    return Button(removing ? "Keep it" : "Disconnect", role: removing ? nil : .destructive) {
      for field in form.connector.fields where field.kind != .text { form.draft?.text[field.key] = "" }

      form.draft?.removing = !removing
    }
    .buttonStyle(BoardButtonStyle())
  }
}

extension ServiceConnector where Extra == EmptyView {
  init(form: ConnectorForm) { self.init(form: form) { EmptyView() } }
}

private struct ConnectorField: View {
  let title: String
  let note: LocalizedStringKey
  let prompt: String
  let kind: Connector.Field.Kind
  @Binding var text: String

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(title).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.text)

      Group {
        switch kind {
        case .text: TextField(title, text: $text, prompt: Text(prompt)).verbatimInput().boardField(mono: true)
        case .secret: SecureField(title, text: $text, prompt: Text(prompt)).verbatimInput().boardField(mono: true)
        case .block:
          TextEditor(text: $text).verbatimInput().frame(height: 96).boardEditor(
            prompt, empty: text.isEmpty, mono: true)
        }
      }
      .labelsHidden()
      .accessibilityLabel(title)

      Text(note).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

extension Connection.State {
  fileprivate var tint: Color {
    switch self {
    case .on: Palette.accent
    case .error: Palette.red
    case .off, .unknown: Palette.dim
    }
  }
}
