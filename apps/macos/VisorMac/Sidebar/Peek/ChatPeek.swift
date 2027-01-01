import SwiftUI
import VisorKit

struct ChatPeek: View {
  @Environment(AppModel.self) private var app
  let row: SidebarRow
  let seen: Ticket
  var need: NeedRow?

  var body: some View {
    let ticket = app.dashboard?.conversation(seen.key) ?? seen
    let read = app.queries[ChatsService.snapshot(ticket.key)]
    let chat = read.value
    let question = chat.flatMap { Message.openQuestion($0.messages) }

    VStack(alignment: .leading, spacing: Space.sm) {
      PeekHeading(
        row: row, project: app.project(at: ticket.repository),
        provider: chat?.agent.model.provider ?? ticket.provider, model: chat?.agent.model.shortName,
        facts: [row.key, ConversationRow.when(ticket.updated)].compactMap(\.self))

      if ticket.kind.hasStages, !ticket.stages.isEmpty { PeekStages(ticket: ticket) }

      if let chat {
        if let request = chat.permission {
          asked(request.title, options: request.options.map(\.label)) { at in
            send("Couldn't answer") {
              try await $0.answerPermission(request.id, option: request.options[at].id, in: ticket.key)
            }
          }
        } else if let question {
          asked(question.question, command: question.command, options: question.options.map(\.label)) { at in
            send("Couldn't send") { try await $0.sendMessage(question.options[at].label, to: ticket.key) }
          }
        } else if let said = said(chat) {
          PeekText(text: said)
        }
      } else {
        PeekWait(problem: read.problem)
      }

      runs(of: ticket)

      if question == nil, chat?.permission == nil, let need { answers(need) }

      if !ticket.isArchived {
        PeekReply(chat: ticket.key, prompt: prompt(ticket, asks: question != nil)) { text in
          send("Couldn't send") { try await $0.sendMessage(text, to: ticket.key) }
        }
      }
    }
    .task(id: ticket.updatedAt) {
      await read.refresh()
    }
  }

  private func prompt(_ ticket: Ticket, asks: Bool) -> String {
    asks ? "Or write an answer" : ticket.status == .running ? "Add something while it works" : "Reply"
  }

  private func said(_ chat: ConversationSnapshot) -> String? {
    if !chat.partial.isEmpty { return String(chat.partial.suffix(400)) }

    return chat.messages.last { $0.role == .assistant && !$0.text.isEmpty }?.text
  }

  @ViewBuilder
  private func asked(
    _ question: String, command: String? = nil, options: [String], choose: @escaping (Int) -> Void
  ) -> some View {
    Text(question).font(.desk(.body, weight: .medium)).foregroundStyle(Palette.text).lineLimit(6)

    if let command {
      ScrollView { Text(command).font(.mono(.note)).frame(maxWidth: .infinity, alignment: .leading) }
        .frame(maxHeight: 120)
        .fixedSize(horizontal: false, vertical: true)
        .padding(Space.xs)
        .background(Palette.panelDark, in: .rect(cornerRadius: Space.xs, style: .continuous))
    }

    WrappingRow(spacing: Space.xs) {
      ForEach(Array(options.enumerated()), id: \.offset) { at, option in
        Button(option) { choose(at) }.buttonStyle(BoardButtonStyle()).help(option)
      }
    }
  }

  @ViewBuilder
  private func runs(of ticket: Ticket) -> some View {
    let here = app.dashboard?.runs(of: ticket.key) ?? []
    let rows = here.map { SidebarRow(run: $0, listed: false) } + (ticket.runs ?? []).map { SidebarRow($0) }

    if !rows.isEmpty { PeekRows(rows: rows) }
  }

  @ViewBuilder
  private func answers(_ need: NeedRow) -> some View {
    let actions = [need.shownPrimary].compactMap(\.self) + need.quickReplies

    if !actions.isEmpty {
      WrappingRow(spacing: Space.xs) {
        ForEach(actions, id: \.id) { action in
          Button(action.label) {
            app.act(action, on: need)
            SidebarPeek.shared.close()
          }
          .buttonStyle(BoardButtonStyle(prominent: action.primary == true))
        }
      }
    }
  }

  private func send(_ failure: String, _ action: @escaping @Sendable (VisorClient) async throws -> Void) {
    app.perform(failure, action)
    SidebarPeek.shared.drafts[seen.key] = nil
    SidebarPeek.shared.close()
  }
}

private struct PeekStages: View {
  let ticket: Ticket

  var body: some View {
    WrappingRow(spacing: Space.sm) {
      ForEach(ticket.stageSteps) { step in
        HStack(spacing: Space.xxs) {
          if step.passed {
            Image(systemName: "checkmark").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.green)
          } else if step.isCurrent, ticket.status == .running {
            LoadingRing(size: .mini, calm: true)
          }

          Text(step.stage.name)
            .fontWeight(step.isCurrent ? .semibold : .regular)
            .foregroundStyle(step.isCurrent ? Palette.text : step.passed ? Palette.muted : Palette.dim)
        }
      }
    }
    .font(.desk(.note))
    .accessibilityElement(children: .combine)
    .accessibilityLabel("Stages")
  }
}

private struct PeekReply: View {
  let chat: String
  let prompt: String
  let send: (String) -> Void
  @FocusState private var typing: Bool

  var body: some View {
    let peek = SidebarPeek.shared
    let draft = Binding {
      peek.drafts[chat] ?? ""
    } set: {
      peek.drafts[chat] = $0
    }
    let text = draft.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)

    HStack(spacing: Space.xs) {
      TextField(prompt, text: draft)
        .fieldText()
        .focused($typing)
        .onSubmit { if !text.isEmpty { send(text) } }

      Button("Send", systemImage: "arrow.up") { send(text) }
        .labelStyle(.iconOnly)
        .font(.system(size: 11, weight: .bold))
        .foregroundStyle(text.isEmpty ? Palette.dim : Palette.onAccent)
        .frame(width: 20, height: 20)
        .background(text.isEmpty ? Palette.text.opacity(0.08) : Palette.accent, in: .circle)
        .buttonStyle(.plain)
        .disabled(text.isEmpty)
    }
    .padding(.leading, Space.sm)
    .padding(.trailing, Space.xxs)
    .frame(height: ControlHeight.regular)
    .background(Palette.text.opacity(0.06), in: .capsule)
    .vimFieldChrome(focused: typing, in: Capsule())
    .onChange(of: typing) { SidebarPeek.shared.typing = typing }
  }
}
