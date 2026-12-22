import SwiftUI
import VisorKit

enum SplitField: Hashable {
  case title(String)
  case brief(String)
  case newTitle, newBrief
}

struct SplitPartRow<Chips: View>: View {
  let line: SplitLine
  let number: Int
  let removable: Bool
  let publishes: Bool
  let instance: String?
  let readiness: SplitPlaces.Readiness?
  let focus: FocusState<SplitField?>.Binding
  let change: (SplitLine) -> Void
  let remove: () -> Void
  let chips: Chips
  @State private var showsBrief = false

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.sm) {
        ProposalField(
          prompt: "Title", text: text(\.title), field: .title(line.id), focus: focus,
          label: "Part \(number) title")

        Button("Remove \(line.title)", systemImage: "xmark", action: remove)
          .labelStyle(QuietIconLabel())
          .buttonStyle(QuietButtonStyle())
          .disabled(!removable)
          .hint("Remove \(line.title)")
      }

      FoldButton(title: "Brief", open: $showsBrief)

      if showsBrief {
        ProposalField(
          prompt: "What it does", text: text(\.brief), field: .brief(line.id), focus: focus,
          label: "Brief for \(line.title)", multiline: true)
      }

      chips

      if publishes {
        HStack(spacing: 6) {
          BrandMark.github.image.resizable().scaledToFit().frame(width: 14, height: 14)
          Text("Opens a pull request")
        }
        .proposalNote()
      }

      if let instance { Text("\(instance) uses its own workflow for this project.").proposalNote() }

      if let readiness { Text(readiness.text).proposalNote(warns: readiness.blocked) }
    }
    .padding(.vertical, Space.sm)
    .cardHairline()
    .onExitCommand { focus.wrappedValue = nil }
  }

  private func text(_ field: WritableKeyPath<SplitLine, String>) -> Binding<String> {
    Binding(
      get: { line[keyPath: field] },
      set: { value in
        guard value != line[keyPath: field] else { return }

        var next = line

        next[keyPath: field] = value
        change(next)
      })
  }
}

struct SplitNewPart: View {
  let focus: FocusState<SplitField?>.Binding
  let add: (_ title: String, _ brief: String) -> Void
  let cancel: () -> Void
  @State private var title = ""
  @State private var brief = ""

  private var line: SplitLine { SplitLine(id: "", title: title, brief: brief).trimmed }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      ProposalField(
        prompt: "Title", text: $title, field: .newTitle, focus: focus, label: "Title of the new part"
      )
      .onSubmit { focus.wrappedValue = .newBrief }

      ProposalField(
        prompt: "What it does", text: $brief, field: .newBrief, focus: focus, label: "Brief for the new part",
        multiline: true)

      HStack(spacing: Space.xs) {
        Button("Add") { add(line.title, line.brief) }.disabled(!line.complete)
        Button("Cancel", action: cancel)
      }
      .buttonStyle(BoardButtonStyle())
      .padding(.top, Space.xxs)
    }
    .padding(.vertical, Space.sm)
    .cardHairline()
    .onExitCommand(perform: cancel)
    .takesWindowFocus { focus.wrappedValue = .newTitle }
  }
}
