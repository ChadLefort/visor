import SwiftUI
import VisorKit

struct QuestionPrompt: View {
  struct Option {
    let label: String
    let description: String?
  }

  struct Item {
    let question: String
    var header: String?
    var multiSelect = false
    let options: [Option]
    var command: String?
  }

  struct Answer {
    let selected: [Int]
    var custom: String?
  }

  let items: [Item]
  let sending: Bool
  let answer: ([Answer]) -> Void

  @State private var step = 0
  @State private var answers: [Answer] = []
  @State private var selected: Set<Int> = []
  @State private var custom = ""
  @FocusState private var typing: Bool

  var body: some View {
    if let current = currentItem {
      VStack(alignment: .leading, spacing: 8) {
        ViewThatFits(in: .vertical) {
          asked(current)
          ScrollView { asked(current) }.scrollBounceBehavior(.basedOnSize).scrollEdgeFades()
        }

        ownAnswer(current)

        if current.multiSelect {
          multiSubmitButton(current)
        }
      }
      .padding(ComposerLook.prompt)
      .composerSurface()
      .overlay {
        if current.command != nil {
          RoundedRectangle(cornerRadius: 26).stroke(Palette.yellow.opacity(0.45))
        }
      }
      .padding(ComposerLook.outer)
    }
  }

  private var currentItem: Item? {
    guard !items.isEmpty else { return nil }

    return items[min(step, items.count - 1)]
  }

  private var isLastStep: Bool { step + 1 >= items.count }

  private var trimmedCustom: String { custom.trimmingCharacters(in: .whitespacesAndNewlines) }

  private func asked(_ item: Item) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      if items.count > 1 || !(item.header ?? "").isEmpty {
        HStack(spacing: 8) {
          if let header = item.header, !header.isEmpty {
            Text(header)
              .font(ChatFont.caption.weight(.semibold))
              .foregroundStyle(Palette.accent)
          }

          if items.count > 1 {
            Text("Question \(step + 1) of \(items.count)")
              .font(ChatFont.caption.weight(.medium))
              .foregroundStyle(Palette.muted)
          }

          Spacer(minLength: 0)

          if step > 0 {
            Button("Back") { goBack() }
              .font(ChatFont.caption.weight(.medium))
              .foregroundStyle(Palette.muted)
              .disabled(sending)
          }
        }
        .padding(.horizontal, 6)
        .padding(.top, 2)
      }

      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Image(systemName: item.command == nil ? "questionmark.bubble" : "exclamationmark.shield")
          .foregroundStyle(item.command == nil ? Palette.accent : Palette.yellow)
        Text(item.question).font(ChatFont.body.weight(.semibold)).foregroundStyle(Palette.text)
      }
      .padding(.horizontal, 6)
      .padding(.top, 4)
      .padding(.bottom, 4)
      .accessibilityAddTraits(.isHeader)

      if let command = item.command {
        CommandBlock(command: command).id(command)
      }

      ForEach(Array(item.options.enumerated()), id: \.offset) { index, option in
        optionRow(option, index: index, multiSelect: item.multiSelect, allows: item.command != nil && index == 0)
      }
    }
  }

  private func optionRow(_ option: Option, index: Int, multiSelect: Bool, allows: Bool) -> some View {
    let checked = selected.contains(index)
    let asked = step

    return Button {
      guard asked == step else { return }

      if multiSelect {
        if checked { selected.remove(index) } else { selected.insert(index) }
      } else {
        advance(from: asked, with: Answer(selected: [index]))
      }
    } label: {
      HStack(spacing: 12) {
        Number(value: index + 1)

        VStack(alignment: .leading, spacing: 2) {
          Text(option.label).font(ChatFont.body.weight(.medium)).foregroundStyle(Palette.text)

          if let description = option.description, !description.isEmpty {
            Text(description).font(ChatFont.subheadline).foregroundStyle(Palette.muted)
          }
        }
        .multilineTextAlignment(.leading)

        Spacer(minLength: 0)

        if multiSelect {
          Image(systemName: checked ? "checkmark.circle.fill" : "circle")
            .font(.system(size: 20))
            .foregroundStyle(checked ? Palette.accent : Palette.border)
        }
      }
      .padding(.horizontal, 12)
      .padding(.vertical, 8)
      .frame(minHeight: 48)
      .row(tint: allows ? Palette.yellow : nil)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(sending)
    .opacity(sending ? 0.6 : 1)
  }

  private func ownAnswer(_ item: Item) -> some View {
    let text = trimmedCustom
    let canSubmit = item.multiSelect ? (!selected.isEmpty || !text.isEmpty) : !text.isEmpty
    let asked = step

    return HStack(spacing: 12) {
      Number(value: item.options.count + 1)

      TextField(
        "Your own answer", text: $custom, prompt: Text("Something else…").foregroundStyle(Palette.dim)
      )
      .focused($typing)
      .accessibilityLabel("Your own answer")
      .submitLabel(isLastStep ? .send : .next)
      .onSubmit {
        guard canSubmit, !sending else { return }

        if item.multiSelect {
          submitMulti(from: asked)
        } else {
          advance(from: asked, with: Answer(selected: [], custom: text))
        }
      }
      .disabled(sending)

      #if os(macOS)
        VimFieldBadge(focused: typing)
      #endif

      if !item.multiSelect {
        SendButton(enabled: !text.isEmpty && !sending) {
          advance(from: asked, with: Answer(selected: [], custom: text))
        }
        .accessibilityLabel(isLastStep ? "Send answer" : "Next question")
      }
    }
    .padding(.leading, 12)
    .padding(.trailing, item.multiSelect ? 12 : 4)
    .padding(.vertical, 4)
    .frame(minHeight: 48)
    .row()
    #if os(macOS)
      .vimFieldChrome(focused: typing, in: RoundedRectangle(cornerRadius: 12, style: .continuous), badge: nil)
    #endif
  }

  private func multiSubmitButton(_ item: Item) -> some View {
    let enabled = (!selected.isEmpty || !trimmedCustom.isEmpty) && !sending
    let asked = step

    return Button {
      submitMulti(from: asked)
    } label: {
      Text(isLastStep ? "Submit" : "Next")
        .font(ChatFont.subheadline.weight(.semibold))
        .frame(maxWidth: .infinity, minHeight: 34)
    }
    .buttonStyle(.glassProminent)
    .foregroundStyle(Palette.onAccent)
    .disabled(!enabled)
    .opacity(enabled ? 1 : 0.5)
    .accessibilityLabel(isLastStep ? "Submit \(item.question)" : "Next question")
  }

  private func submitMulti(from asked: Int) {
    let text = trimmedCustom

    advance(from: asked, with: Answer(selected: selected.sorted(), custom: text.isEmpty ? nil : text))
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI runs a button again for a click that lands before its row is redrawn
  /// Takes an answer only for the question it was drawn under, so a second fast click can't answer the next one unseen.
  private func advance(from asked: Int, with next: Answer) {
    guard asked == step else { return }

    let all = answers + [next]

    if isLastStep {
      typing = false
      answer(all)
    } else {
      answers = all
      step += 1
      selected = []
      custom = ""
      typing = false
    }
  }

  private func goBack() {
    guard step > 0, let previous = answers.popLast() else { return }

    step -= 1
    selected = Set(previous.selected)
    custom = previous.custom ?? ""
    typing = false
  }
}

private struct Number: View {
  let value: Int

  var body: some View {
    Text("\(value)")
      .font(.mono(12))
      .foregroundStyle(Palette.muted)
      .frame(width: 24, height: 24)
      .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.border))
      .accessibilityHidden(true)
  }
}

private struct CommandBlock: View {
  let command: String

  @State private var expanded = false
  @State private var clipped = false

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      ViewThatFits(in: .vertical) {
        text
        ScrollView { text }
          .scrollDisabled(!expanded)
          .scrollEdgeFades()
          .onAppear { clipped = true }
      }
      .frame(maxHeight: Self.lineHeight * (expanded ? 14 : 4))
      .padding(.horizontal, 10)
      .padding(.vertical, 8)
      .background(Palette.panelDark, in: .rect(cornerRadius: 10))
      .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.borderSubtle))
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("Command to run")
      .accessibilityValue(command)

      if clipped {
        Button(expanded ? "Show less" : "Show full command") { expanded.toggle() }
          .font(ChatFont.subheadline.weight(.medium))
          .foregroundStyle(Palette.accent)
          .frame(minHeight: 32)
      }
    }
    .padding(.horizontal, 2)
  }

  private var text: some View {
    Text(command)
      .font(.mono(12))
      .foregroundStyle(Palette.string)
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
  }

  private static let lineHeight: CGFloat = 16
}

extension View {
  func row(tint: Color? = nil) -> some View {
    background(tint.map { $0.opacity(0.1) } ?? ComposerLook.questionRowFill, in: .rect(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).stroke(tint.map { $0.opacity(0.55) } ?? Palette.borderSubtle))
  }
}
