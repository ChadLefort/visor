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
        SplitTextField(
          prompt: "Title", text: text(\.title), field: .title(line.id), focus: focus,
          label: "Part \(number) title")

        Button("Remove \(line.title)", systemImage: "xmark", action: remove)
          .labelStyle(QuietIconLabel())
          .buttonStyle(QuietButtonStyle())
          .disabled(!removable)
          .hint("Remove \(line.title)")
      }

      Button {
        withAnimation(DeskMotion.enter) { showsBrief.toggle() }
      } label: {
        HStack(spacing: 6) {
          Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
            .rotationEffect(.degrees(showsBrief ? 90 : 0))
          Text("Brief").font(ChatFont.chip)
        }
        .frame(minHeight: 24)
        .padding(.trailing, Space.xs)
      }
      .buttonStyle(QuietButtonStyle())
      .accessibilityValue(showsBrief ? "Shown" : "Folded")

      if showsBrief {
        SplitTextField(
          prompt: "What it does", text: text(\.brief), field: .brief(line.id), focus: focus,
          label: "Brief for \(line.title)", multiline: true)
      }

      chips

      if publishes {
        HStack(spacing: 6) {
          BrandMark.github.image.resizable().scaledToFit().frame(width: 14, height: 14)
          Text("Opens a pull request")
        }
        .splitNote()
      }

      if let instance { Text("\(instance) uses its own workflow for this project.").splitNote() }

      if let readiness { Text(readiness.text).splitNote(warns: readiness.blocked) }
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
      SplitTextField(
        prompt: "Title", text: $title, field: .newTitle, focus: focus, label: "Title of the new part"
      )
      .onSubmit { focus.wrappedValue = .newBrief }

      SplitTextField(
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

private struct SplitTextField: View {
  let prompt: String
  @Binding var text: String
  let field: SplitField
  let focus: FocusState<SplitField?>.Binding
  let label: String
  var multiline = false

  var body: some View {
    TextField(label, text: $text, prompt: Text(prompt), axis: .vertical)
      .textFieldStyle(.plain)
      .font(.system(size: 15, weight: multiline ? .regular : .semibold))
      .lineLimit(1...(multiline ? 12 : 3))
      .labelsHidden()
      .focused(focus, equals: field)
      .openField(focused: focus.wrappedValue == field, multiline: multiline)
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityLabel(label)
  }
}

extension View {
  func splitNote(warns: Bool = false) -> some View {
    font(.system(size: 13))
      .foregroundStyle(warns ? Palette.yellow : Palette.muted)
  }
}
