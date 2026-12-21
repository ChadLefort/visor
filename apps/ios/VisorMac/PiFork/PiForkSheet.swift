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
          .font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
          .accessibilityAddTraits(.isHeader)

        details

        HStack(spacing: Space.sm) { actions }.frame(maxWidth: .infinity, alignment: .trailing)
      }
      .padding(Space.md)
    }
    .task { await fork.prepare(ticket.key, model.client) }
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
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, Space.xs)
      }
      .foregroundStyle(Palette.text)

      if fork.stale {
        Text("The conversation changed. Refresh to copy its latest state.").foregroundStyle(Palette.muted)
      }

      made

      if let problem = fork.problem {
        Label(problem, systemImage: "exclamationmark.triangle.fill")
          .foregroundStyle(Palette.red)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .font(.system(size: 14))
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder private var actions: some View {
    if fork.made != nil {
      Button("Done") { dismiss() }.keyboardShortcut(.defaultAction).buttonStyle(BoardButtonStyle(prominent: true))
    } else if fork.stale {
      Button("Refresh Conversation") { Task { await fork.refresh(ticket.key, model.client) } }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(fork.busy)
    } else {
      Button("Cancel") { dismiss() }.buttonStyle(BoardButtonStyle())

      Button(fork.createLabel) { Task { await fork.create(ticket.key, model.client) } }
        .keyboardShortcut(.defaultAction)
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(!fork.canCreate)
    }
  }

  @ViewBuilder private var made: some View {
    if let session = fork.made {
      HStack(spacing: Space.sm) {
        Label("Session ready, \(session.messageCount) messages", systemImage: "checkmark.circle.fill")
          .foregroundStyle(Palette.green)
        Spacer(minLength: Space.sm)
        Button("Download Session…") { Task { await download(session) } }
          .buttonStyle(BoardButtonStyle())
      }

      Text("The download stays unchanged when you continue in Pi. Review it for sensitive content before sharing.")
        .font(.system(size: 12)).foregroundStyle(Palette.dim).fixedSize(horizontal: false, vertical: true)

      if let command = fork.command { resume(command) }
    }
  }

  private func resume(_ command: PiForkCommand) -> some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      Text("Resume in Pi").heading(.section)
      Text("Run this on the computer hosting the app, with the Pi CLI installed.").foregroundStyle(Palette.muted)

      HStack(alignment: .top, spacing: Space.sm) {
        Text(command.command)
          .font(.mono(12))
          .foregroundStyle(Palette.text)
          .textSelection(.enabled)
          .frame(maxWidth: .infinity, alignment: .leading)
          .fixedSize(horizontal: false, vertical: true)

        Button("Copy Command", systemImage: fork.copied ? "checkmark" : "doc.on.doc") {
          Clipboard.copy(command.command)
          fork.copied = true
        }
        .labelStyle(.iconOnly)
        .buttonStyle(HoverRowStyle(radius: 6))
        .foregroundStyle(Palette.muted)
        .hint("Copy command")
      }
      .padding(Space.md)
      .deskPanel(Palette.panelDark, radius: Space.rowRadius)

      if fork.copied { Text("Copied. Run it in your terminal.").font(.system(size: 12)).foregroundStyle(Palette.green) }

      Text("Pi opens a separate directory, not the task's checkout. This is not a sandbox.")
        .font(.system(size: 12)).foregroundStyle(Palette.dim)

      Label(
        "Before using the task's checkout, stop the task in the app and verify its work and cleanup have finished. "
          + "Don't let both sessions write there.", systemImage: "exclamationmark.triangle"
      )
      .font(.system(size: 12))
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
  private var checkpoint: String?
  private var request = UUID().uuidString
  private var failed = false
  private var asked = false
  private(set) var made: PiFork?
  private(set) var command: PiForkCommand?
  private(set) var stale = false
  private(set) var busy = false
  var problem: String?
  var copied = false

  var canCreate: Bool { checkpoint != nil && !busy && (!asked || failed) }

  var createLabel: String {
    if busy || (checkpoint == nil && problem == nil) { return "Preparing…" }

    return failed ? "Try Again" : "Create Pi Session"
  }

  func prepare(_ key: String, _ client: VisorClient?) async {
    guard let client else { return }

    do {
      checkpoint = try await client.piForkCheckpoint(key)
    } catch {
      problem = error.localizedDescription
    }
  }

  func create(_ key: String, _ client: VisorClient?) async {
    guard let client, let checkpoint else { return }

    busy = true
    asked = true
    problem = nil
    defer { busy = false }

    do {
      switch try await client.forkToPi(key, request: request, checkpoint: checkpoint) {
      case .made(let fork):
        failed = false
        made = fork
        command = try await client.piForkCommand(key, fork: fork.id)
      case .stale:
        failed = false
        stale = true
      }
    } catch {
      failed = made == nil
      problem = error.localizedDescription
    }
  }

  func refresh(_ key: String, _ client: VisorClient?) async {
    busy = true
    defer { busy = false }

    checkpoint = nil
    await prepare(key, client)
    guard checkpoint != nil else { return }

    request = UUID().uuidString
    stale = false
    asked = false
    copied = false
  }
}
