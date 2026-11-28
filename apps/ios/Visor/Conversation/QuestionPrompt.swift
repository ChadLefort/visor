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
  }

  struct Answer {
    let selected: [Int]
    var custom: String?
  }

  let items: [Item]
  /// Whether an answer is on its way, which holds the rest until it's sent or comes back.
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
          ScrollView { asked(current) }.scrollBounceBehavior(.basedOnSize)
        }

        ownAnswer(current)

        if current.multiSelect {
          multiSubmitButton(current)
        }
      }
      .padding(10)
      .composerSurface()
      .padding(.horizontal, 12)
      .padding(.bottom, 6)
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
              .font(.caption.weight(.semibold))
              .foregroundStyle(Palette.accent)
          }

          if items.count > 1 {
            Text("Question \(step + 1) of \(items.count)")
              .font(.caption.weight(.medium))
              .foregroundStyle(Palette.muted)
          }

          Spacer(minLength: 0)

          if step > 0 {
            Button("Back") { goBack() }
              .font(.caption.weight(.medium))
              .foregroundStyle(Palette.muted)
              .disabled(sending)
          }
        }
        .padding(.horizontal, 6)
        .padding(.top, 2)
      }

      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Image(systemName: "questionmark.bubble").foregroundStyle(Palette.accent)
        Text(item.question).font(.body.weight(.semibold)).foregroundStyle(Palette.text)
      }
      .padding(.horizontal, 6)
      .padding(.top, 4)
      .padding(.bottom, 4)
      .accessibilityAddTraits(.isHeader)

      ForEach(Array(item.options.enumerated()), id: \.offset) { index, option in
        optionRow(option, index: index, multiSelect: item.multiSelect)
      }
    }
  }

  private func optionRow(_ option: Option, index: Int, multiSelect: Bool) -> some View {
    let checked = selected.contains(index)

    return Button {
      if multiSelect {
        if checked { selected.remove(index) } else { selected.insert(index) }
      } else {
        advance(with: Answer(selected: [index]))
      }
    } label: {
      HStack(spacing: 12) {
        Number(value: index + 1)

        VStack(alignment: .leading, spacing: 2) {
          Text(option.label).font(.body.weight(.medium)).foregroundStyle(Palette.text)

          if let description = option.description, !description.isEmpty {
            Text(description).font(.subheadline).foregroundStyle(Palette.muted)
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
      .row()
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(sending)
    .opacity(sending ? 0.6 : 1)
  }

  private func ownAnswer(_ item: Item) -> some View {
    let text = trimmedCustom
    let canSubmit = item.multiSelect ? (!selected.isEmpty || !text.isEmpty) : !text.isEmpty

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
          submitMulti()
        } else {
          advance(with: Answer(selected: [], custom: text))
        }
      }
      .disabled(sending)

      if !item.multiSelect {
        SendButton(enabled: !text.isEmpty && !sending) {
          advance(with: Answer(selected: [], custom: text))
        }
        .accessibilityLabel(isLastStep ? "Send answer" : "Next question")
      }
    }
    .padding(.leading, 12)
    .padding(.trailing, item.multiSelect ? 12 : 4)
    .padding(.vertical, 4)
    .frame(minHeight: 48)
    .row()
  }

  private func multiSubmitButton(_ item: Item) -> some View {
    let enabled = (!selected.isEmpty || !trimmedCustom.isEmpty) && !sending

    return Button {
      submitMulti()
    } label: {
      Text(isLastStep ? "Submit" : "Next")
        .font(.subheadline.weight(.semibold))
        .frame(maxWidth: .infinity, minHeight: 34)
    }
    .buttonStyle(.glassProminent)
    .foregroundStyle(Palette.onAccent)
    .disabled(!enabled)
    .opacity(enabled ? 1 : 0.5)
    .accessibilityLabel(isLastStep ? "Submit \(item.question)" : "Next question")
  }

  private func submitMulti() {
    let text = trimmedCustom

    advance(with: Answer(selected: selected.sorted(), custom: text.isEmpty ? nil : text))
  }

  private func advance(with next: Answer) {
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

extension View {
  func row() -> some View {
    background(Palette.panelDark, in: .rect(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.borderSubtle))
  }
}
