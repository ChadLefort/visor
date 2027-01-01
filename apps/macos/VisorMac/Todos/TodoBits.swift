import SwiftUI
import VisorKit

struct TodoCheck: View {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo

  var body: some View {
    Button {
      app.toggle(todo)
    } label: {
      RoundedRectangle(cornerRadius: 4, style: .continuous)
        .fill(todo.done ? Palette.accent : .clear)
        .strokeBorder(todo.done ? Palette.accent : Palette.muted, lineWidth: 1)
        .overlay {
          if todo.done {
            Image(systemName: "checkmark").font(.system(size: 12, weight: .bold)).foregroundStyle(Palette.onAccent)
          }
        }
        .frame(width: 22, height: 22)
        .padding(8)
        .contentShape(.rect)
    }
    .buttonStyle(RowButtonStyle())
    .hint(todo.done ? "Reopen \(todo.title)" : "Complete \(todo.title)")
  }
}

struct TodoCapture: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  var withLinks = false
  @State private var text = ""
  @State private var links = TodoLinks()
  @State private var linking = false
  @State private var sending = false
  @FocusState private var focused: Bool

  static let height: CGFloat = 48

  var body: some View {
    let vimMode: PromptMode? = focused && keyboard.preferences.vim ? TextVim.shared.mode : nil

    HStack(spacing: Space.xs) {
      TextField("What needs doing?", text: $text).textFieldStyle(.plain).font(ComposerText.font).focused($focused)

      if withLinks {
        ForEach(linked) { choice in
          Button {
            links.change(choice, set: false)
          } label: {
            ChipLabel(choice.name, systemImage: "xmark", active: true)
          }
          .buttonStyle(.plain)
          .accessibilityLabel("Remove \(choice.name)")
        }

        Button {
          linking = true
        } label: {
          ChipLabel("Link", systemImage: "link", open: linking)
        }
        .buttonStyle(.plain)
        .help("Link a ticket, project, chat or web page")
        .anchoredPopover(isPresented: $linking, arrowEdge: .bottom) { linkPicker }
      }

      SendButton(
        label: "Add todo", enabled: !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, action: add)
    }
    .todoCaptureBar()
    .vimFieldRing(mode: vimMode, in: Capsule())
    .vimTextField(TextVimRegistration(kind: .field, multiline: false, styled: true))
    .onSubmit(add)
    .disabled(sending)
  }

  private var linkPicker: some View {
    LinkPicker(offer: TodoLinks.offer(chats: chats, events: false), client: app.client, rules: links.rules(linked)) {
      choice, set in
      links.change(choice, set: set)

      return true
    }
  }

  private var chats: [LinkChat] { (app.dashboard?.conversations ?? []).map(LinkChat.init) }

  private var linked: [LinkChoice] { links.choices(projects: app.dashboard?.projects ?? [], chats: chats) }

  private func add() {
    let title = text.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !title.isEmpty, title.utf16.count <= ServerLimits.server.todoTitle else { return }

    sending = true

    Task {
      defer { sending = false }

      guard
        await app.attempt(
          "Couldn't add the todo",
          { [links] in
            try await $0.addTodo(NewTodo(title: title, notes: "", links: links))
          }) != nil
      else { return }

      text = ""
      links = TodoLinks()
      focused = true
      if keyboard.preferences.vim { Task { TextVim.shared.resetToInsert() } }
    }
  }
}

// oxlint-disable-next-line visor/comments -- AppKit gives a new text field the keys, even for the one frame the skeleton shows, so this is the capture field without one
struct TodoCaptureGhost: View {
  var body: some View {
    Text("What needs doing?")
      .font(ComposerText.font)
      .foregroundStyle(Palette.dim)
      .frame(maxWidth: .infinity, alignment: .leading)
      .todoCaptureBar()
      .accessibilityHidden(true)
  }
}

extension View {
  fileprivate func todoCaptureBar() -> some View {
    padding(.leading, Space.md)
      .padding(.trailing, Space.xs)
      .frame(height: TodoCapture.height)
      .paperGlass(Palette.panel, in: .capsule)
  }
}

private struct TodoPreview: View {
  let todo: OwnerTodo

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        Image(systemName: todo.done ? "checkmark.square.fill" : "square")
          .foregroundStyle(todo.done ? Palette.accent : Palette.dim)
        Text(todo.title).font(.desk(.body, weight: .semibold)).foregroundStyle(Palette.text)
      }

      if !todo.notes.isEmpty {
        Text(todo.notes).font(.desk(.note)).foregroundStyle(Palette.muted).lineLimit(6)
      }

      if let detail = todo.dueDetail ?? todo.dueDay {
        Label(detail, systemImage: todo.repeats ? "repeat" : "clock").font(.desk(.note))
          .foregroundStyle(todo.dueTint)
      }

      if let ticket = todo.ticket { Text(ticket).font(.mono(.note)).foregroundStyle(Palette.dim) }
    }
  }
}

extension OwnerTodo {
  var dueTint: Color { overdue ? Palette.yellow : Palette.muted }
}

extension View {
  func todoMenu(_ todo: OwnerTodo, deleting: Binding<Bool>, open: @escaping () -> Void) -> some View {
    itemActions {
      TodoMenuItems(todo: todo, open: open) { deleting.wrappedValue = true }
    } preview: {
      TodoPreview(todo: todo)
    }
    .todoDeletion(todo, isPresented: deleting)
  }
}

struct TodoMenuItems: View {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo
  let open: () -> Void
  let delete: () -> Void

  var body: some View {
    Button("Open details", systemImage: "sidebar.trailing", action: open)
    Button(todo.done ? "Reopen" : "Complete", systemImage: todo.done ? "arrow.uturn.backward" : "checkmark") {
      app.toggle(todo)
    }
    Section { Button("Delete todo", systemImage: "trash", role: .destructive, action: delete) }
  }
}
