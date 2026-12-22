import SwiftUI
import VisorKit

struct TodoDrawer: View {
  @Environment(AppModel.self) private var app
  @State private var draft: TodoDraft
  @State private var deleting = false
  @FocusState private var titleFocused: Bool
  let close: () -> Void

  init(todo: OwnerTodo, close: @escaping () -> Void) {
    _draft = State(initialValue: TodoDraft(todo: todo))
    self.close = close
  }

  var body: some View {
    VStack(spacing: 0) {
      EventPanelHeader {
        TodoCheck(todo: app.dashboard?.todos?.first { $0.id == draft.todo.id } ?? draft.todo).padding(-Space.xs)
          .frame(height: 32)
      } title: {
        TextField("Title", text: $draft.title, prompt: Text("What needs doing?"), axis: .vertical)
          .textFieldStyle(.plain)
          .foregroundStyle(draft.todo.done ? Palette.dim : Palette.text)
          .lineLimit(1...3)
          .focused($titleFocused)
          .openField(focused: titleFocused)
      }

      EventPanelRows {
        EventPanelRow("calendar") { due }

        if draft.hasDue {
          TodoRepeatSection(schedule: $draft.schedule, due: draft.due, zone: draft.zone)
        }

        EventPanelRow("text.alignleft") { TodoNotes(text: $draft.notes) }

        EventPanelRow("link") { links }

        EventPanelRow("sparkles") { AgentWork(item: ScheduledItem(draft.todo)) }

        if !draft.todo.done {
          TodoStartSection(start: $draft.start, links: draft.links, workflows: draft.workflows(app))
        }
      }
      .frame(maxHeight: .infinity, alignment: .top)

      DrawerFooter { actions }
    }
    .todoDraft(draft)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Todo")
  }

  private var due: some View {
    VStack(spacing: Space.xs) {
      EventPanelField("Due") {
        Toggle("Due", isOn: $draft.hasDue.animation(DeskMotion.enter))
          .labelsHidden()
          .toggleStyle(BoardSwitchStyle())
      }

      if draft.hasDue { EventPanelField("When") { DateField(label: "When", date: $draft.due) } }
    }
  }

  private var links: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      EventPanelLinks(
        items: draft.linked(app), remove: { choice in Task { _ = await draft.link(choice, set: false, in: app) } },
        linking: $draft.linking
      ) { TodoLinkPicker(draft: draft) }

      if let problem = draft.linksProblem {
        Text(problem).font(.system(size: 12.5)).foregroundStyle(Palette.red)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  @ViewBuilder private var actions: some View {
    Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
      .labelStyle(.iconOnly)
      .hint("Delete todo")
      .todoDeletion(draft.todo, isPresented: $deleting, deleted: close)

    Spacer(minLength: 0)

    if !draft.todo.done {
      Button("Start", systemImage: "play") { Task { await draft.begin(app, started: close) } }
        .hint("Start on it in a conversation")
        .disabled(draft.starting)
    }

    Button("Save") {
      draft.save(app)
      close()
    }
    .buttonStyle(BoardButtonStyle(prominent: true))
    .keyboardShortcut(.defaultAction)
    .disabled(!draft.savable)
  }
}

private struct TodoNotes: View {
  @Environment(MarkdownFocus.self) private var markdownFocus
  @Binding var text: String
  @State private var id = UUID()
  @State private var width: CGFloat = 0
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var selection = NSRange(location: 0, length: 0)
  @State private var focused = false

  private static let prompt = "Add notes"
  private static let size: CGFloat = 14

  var body: some View {
    let height = MarkdownLook.textHeight(text, width: width, size: Self.size)

    HStack(alignment: .top, spacing: Space.xs) {
      MarkdownTextArea(
        text: $text, selectionRange: $selection, isFocused: $focused, prompt: Self.prompt, inset: 0, size: Self.size,
        limit: ServerLimits.server.todoNotes
      )
      .frame(height: min(max(height, 48), 280))
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
      .openField(focused: focused, multiline: true)

      ExpandButton(expanded: expanded).padding(.trailing, -Space.sm)
    }
    .alignmentGuide(.firstTextBaseline) { [gap = Space.xxs, size = Self.size] in
      $0[.top] + gap + NSFont.systemFont(ofSize: size).ascender
    }
    .onDisappear { if markdownFocus.shown?.id == id { markdownFocus.close() } }
  }

  private var expanded: Binding<Bool> {
    Binding {
      markdownFocus.shown?.id == id
    } set: { open in
      guard open else { return markdownFocus.close() }

      markdownFocus.open(
        MarkdownFocus.Shown(
          id: id, title: "Notes", text: $text, prompt: Self.prompt, limit: ServerLimits.server.todoNotes
        ) { AnyView(MarkdownText(text: $0)) })
    }
  }
}
