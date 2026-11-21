import SwiftUI
import VisorKit

/// What the agent asked, in the composer's place until the owner answers, as the web's prompt is:
/// the question, its options with what each means, and a last row for an answer of their own. The
/// options scroll when they and the keyboard don't fit.
struct QuestionPrompt: View {
  let question: Question
  /// Whether an answer is on its way, which holds the rest until it's sent or comes back.
  let sending: Bool
  let answer: (String) -> Void
  @State private var custom = ""
  @FocusState private var typing: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      ViewThatFits(in: .vertical) {
        asked
        ScrollView { asked }.scrollBounceBehavior(.basedOnSize)
      }

      ownAnswer
    }
    .padding(10)
    .composerSurface()
    .padding(.horizontal, 12)
    .padding(.bottom, 6)
  }

  private var asked: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Image(systemName: "questionmark.bubble").foregroundStyle(Palette.accent)
        Text(question.question).font(.body.weight(.semibold)).foregroundStyle(Palette.text)
      }
      .padding(.horizontal, 6)
      .padding(.top, 4)
      .padding(.bottom, 4)
      .accessibilityAddTraits(.isHeader)

      ForEach(Array(question.options.enumerated()), id: \.offset) { index, option in
        Button {
          answer(option.label)
        } label: {
          HStack(spacing: 12) {
            Number(value: index + 1)

            VStack(alignment: .leading, spacing: 2) {
              Text(option.label).font(.body.weight(.medium)).foregroundStyle(Palette.text)

              if let description = option.description {
                Text(description).font(.subheadline).foregroundStyle(Palette.muted)
              }
            }
            .multilineTextAlignment(.leading)

            Spacer(minLength: 0)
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
    }
  }

  private var ownAnswer: some View {
    let text = custom.trimmingCharacters(in: .whitespacesAndNewlines)

    return HStack(spacing: 12) {
      Number(value: question.options.count + 1)

      TextField(
        "Your own answer", text: $custom, prompt: Text("Something else…").foregroundStyle(Palette.dim)
      )
      .focused($typing)
      .accessibilityLabel("Your own answer")
      .submitLabel(.send)
      .onSubmit { if !text.isEmpty && !sending { answer(text) } }
      .disabled(sending)

      SendButton(enabled: !text.isEmpty && !sending) { answer(text) }
        .accessibilityLabel("Send answer")
    }
    .padding(.leading, 12)
    .padding(.trailing, 4)
    .padding(.vertical, 4)
    .frame(minHeight: 48)
    .row()
  }
}

/// An option's number, as the web shows the key that picks it.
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
  /// One of the prompt's rows, on the theme's dark panel with a fine border.
  fileprivate func row() -> some View {
    background(Palette.panelDark, in: .rect(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.borderSubtle))
  }
}
