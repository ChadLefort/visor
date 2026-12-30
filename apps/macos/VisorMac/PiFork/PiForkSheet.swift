import SwiftUI
import UniformTypeIdentifiers
import VisorKit

struct PiForkSheet: View {
  @Environment(ConversationModel.self) private var model
  private let dismiss = DetailDismiss()
  let ticket: Ticket
  @State private var fork = PiForkAttempt()
  @State private var saving: PiSession?

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich + 60, maxHeight: 640) {
      VStack(alignment: .leading, spacing: Space.md) {
        Text("Fork \(ticket.shownKey ?? ticket.summary) to Pi")
          .font(.desk(.title, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
          .accessibilityAddTraits(.isHeader)

        details

        HStack(spacing: Space.sm) { actions }.frame(maxWidth: .infinity, alignment: .trailing)
      }
      .padding(Space.md)
    }
    .fileExporter(
      isPresented: Binding(get: { saving != nil }, set: { if !$0 { saving = nil } }), item: saving,
      contentTypes: [.data], defaultFilename: saving?.filename
    ) { _ in }
  }

  private var details: some View {
    VStack(alignment: .leading, spacing: Space.lg) {
      Text("Copy the current conversation into the Pi CLI. The app keeps running, and changes don't sync back.")
        .foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)

      DisclosureGroup("What's copied") {
        Text(
          "The current conversation context, including any summaries. Reviewer conversations, task approvals and "
            + "private app state stay in the app."
        )
        .foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)
      }
      .foldsFromLabel()
      .foregroundStyle(Palette.text)

      made

      if let problem = fork.problem {
        Label(problem, systemImage: "exclamationmark.triangle.fill")
          .foregroundStyle(Palette.red)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .font(.desk(.row))
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder private var actions: some View {
    if fork.made != nil {
      Button("Done") { dismiss() }.keyboardShortcut(.defaultAction).buttonStyle(BoardButtonStyle(prominent: true))
    } else {
      Button("Cancel") { dismiss() }.buttonStyle(BoardButtonStyle())

      Button(fork.createLabel) { Task { await fork.create(ticket.key, model.client) } }
        .keyboardShortcut(.defaultAction)
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(fork.busy)
    }
  }

  @ViewBuilder private var made: some View {
    if let session = fork.made {
      HStack(spacing: Space.sm) {
        Label("Session ready, \(session.messageCount) messages", systemImage: "checkmark.circle.fill")
          .foregroundStyle(Palette.green)
        Spacer(minLength: Space.sm)
        Button("Download session…") { Task { await download(session) } }
          .buttonStyle(BoardButtonStyle())
      }

      Text("The download stays unchanged when you continue in Pi. Review it for sensitive content before sharing.")
        .font(.desk(.caption)).foregroundStyle(Palette.dim).fixedSize(horizontal: false, vertical: true)

      resume(session.command)
    }
  }

  private func resume(_ command: String) -> some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      Text("Resume in Pi").heading(.section)
      Text(Sentences.shared.piFork.run).foregroundStyle(Palette.muted)

      HStack(alignment: .top, spacing: Space.sm) {
        Text(command)
          .font(.mono(.caption))
          .foregroundStyle(Palette.text)
          .textSelection(.enabled)
          .frame(maxWidth: .infinity, alignment: .leading)
          .fixedSize(horizontal: false, vertical: true)

        Button("Copy command", systemImage: fork.copied ? "checkmark" : "doc.on.doc") {
          Clipboard.copy(command)
          fork.copied = true
        }
        .labelStyle(.iconOnly)
        .buttonStyle(HoverRowStyle(radius: 6))
        .foregroundStyle(Palette.muted)
        .hint("Copy command")
      }
      .padding(Space.md)
      .deskPanel(Palette.panelDark, radius: Space.rowRadius)

      if fork.copied { Text("Copied. Run it in your terminal.").font(.desk(.caption)).foregroundStyle(Palette.green) }

      Text("Pi opens a separate directory, not the task's checkout. This is not a sandbox.")
        .font(.desk(.caption)).foregroundStyle(Palette.dim)

      Label(
        "Before using the task's checkout, stop the task in the app and verify its work and cleanup have finished. "
          + "Don't let both sessions write there.", systemImage: "exclamationmark.triangle"
      )
      .font(.desk(.caption))
      .foregroundStyle(Palette.yellow)
      .fixedSize(horizontal: false, vertical: true)
    }
    .padding(.top, Space.xs)
  }

  private func download(_ session: PiFork) async {
    do {
      guard let client = model.client else { return }

      saving = PiSession(
        data: try await client.piForkSession(ticket.key, fork: session.id), filename: "\(ticket.key)-pi-session.jsonl")
    } catch {
      fork.problem = error.localizedDescription
    }
  }
}

private struct PiSession: Transferable {
  let data: Data
  let filename: String

  static var transferRepresentation: some TransferRepresentation {
    DataRepresentation(exportedContentType: .data) { $0.data }
  }
}

@Observable
private final class PiForkAttempt {
  private(set) var made: PiFork?
  private(set) var busy = false
  var problem: String?
  var copied = false

  var createLabel: String {
    if busy { return "Preparing…" }

    return problem == nil ? "Create Pi session" : "Try again"
  }

  func create(_ key: String, _ client: VisorClient?) async {
    guard let client else { return }

    busy = true
    problem = nil
    defer { busy = false }

    do {
      made = try await client.forkToPi(key)
    } catch {
      problem = error.localizedDescription
    }
  }
}
