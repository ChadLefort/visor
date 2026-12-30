import SwiftUI
import VisorKit

struct CouncilSection: View {
  let run: CouncilRun
  let agents: [StageAgent]
  let open: (StageAgent) -> Void

  var body: some View {
    Divider().overlay(Palette.borderSubtle)

    HStack {
      Label(run.heading, systemImage: "person.3").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
      Spacer()
      CouncilMenu(run: run)
    }

    CouncilRoles(run: run, agents: agents, open: open)
  }
}

struct CouncilMenu: View {
  @Environment(ConversationModel.self) private var model
  let run: CouncilRun
  @State private var stopping = false

  var body: some View {
    if run.working {
      Menu {
        Button("Stop council", systemImage: "stop.fill", role: .destructive) { stopping = true }
      } label: {
        Image(systemName: "ellipsis").frame(width: 32, height: 32)
      }
      .rowMenu("More for the \(run.council) council")
      .confirmationDialog("Stop the \(run.council) council?", isPresented: $stopping, titleVisibility: .visible) {
        Button("Stop council", role: .destructive) {
          model.perform("Couldn't stop the \(run.council) council") { [key = model.key, id = run.id] in
            try await $0.stopCouncil(id, in: key)
          }
        }
      }
    }
  }
}

struct CouncilRoles: View {
  let run: CouncilRun
  let agents: [StageAgent]
  let open: (StageAgent) -> Void

  var body: some View {
    if let error = run.error { Text(error).font(ChatFont.footnote).foregroundStyle(Palette.red) }

    ForEach(run.roles, id: \.self) { role in
      Text("\(role.heading) · \(run.roleLine(role))")
        .font(ChatFont.caption.weight(.semibold)).foregroundStyle(Palette.dim)

      ForEach(run.members(role)) { member in
        let agent = agents.first { $0.id == member.agent }

        Button {
          if let agent { open(agent) }
        } label: {
          CouncilMemberRow(member: member)
        }
        .buttonStyle(.plain)
        .disabled(agent == nil)
      }
    }
  }
}

extension CouncilRun {
  var heading: String {
    let ended: [Phase: String] = [.done: "done", .failed: "failed", .stopped: "stopped"]

    return ["Council: \(council)", ended[phase]].compactMap(\.self).joined(separator: " · ")
  }
}

private struct CouncilMemberRow: View {
  let member: CouncilMember

  var body: some View {
    HStack(spacing: 12) {
      icon.frame(width: 22)

      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 6) {
          Text(member.title).font(ChatFont.body.weight(.semibold)).foregroundStyle(Palette.text)
          #if os(macOS)
            AgentRuntime(model: member.model, thinking: nil)
              .font(.desk(.caption)).foregroundStyle(Palette.muted).lineLimit(1)
          #else
            Text(member.label).font(ChatFont.footnote).foregroundStyle(Palette.muted).lineLimit(1)
          #endif
          if let diff = member.diff { CouncilDiffText(diff: diff) }
        }

        if member.state == .running {
          TimelineView(.periodic(from: .now, by: 1)) { meta(at: $0.date) }
        } else {
          meta(at: .now)
        }
      }

      Spacer(minLength: 0)
    }
    .contentShape(.rect)
    .accessibilityElement(children: .combine)
    .accessibilityValue(member.state.words)
  }

  private func meta(at now: Date) -> some View {
    Text(member.meta(now: now)).font(ChatFont.footnote)
      .foregroundStyle(member.error == nil ? Palette.muted : Palette.red)
      .lineLimit(2)
  }

  @ViewBuilder private var icon: some View {
    switch member.state {
    case .running: LoadingRing(size: .small, calm: true)
    case .done: Image(systemName: "checkmark").foregroundStyle(Palette.accent)
    case .failed: Image(systemName: "xmark").foregroundStyle(Palette.red)
    case .stopped: Image(systemName: "stop.fill").foregroundStyle(Palette.dim)
    case .waiting, .other: Image(systemName: "circle.dashed").foregroundStyle(Palette.dim)
    }
  }
}

struct CouncilDiffText: View {
  let diff: CouncilMember.Diff

  var body: some View {
    Text(
      "\(Text("+\(diff.added)").foregroundStyle(Palette.green)) \(Text("-\(diff.removed)").foregroundStyle(Palette.red)), \(diff.files) \(diff.files == 1 ? "file" : "files")"
    )
    .font(.mono(12))
    .foregroundStyle(Palette.muted)
  }
}

struct CouncilReportView: View {
  @Environment(ConversationModel.self) private var model
  let message: Message
  let note: CouncilReportNote
  @State private var reviewer = 1

  var body: some View {
    #if os(macOS)
      ReportRow(title: "Council: \(note.name)", badge: "Council report") {
        ReportMark(symbol: "person.3")
      } content: {
        report
      }
    #else
      VStack(alignment: .leading, spacing: 12) {
        HStack(spacing: 8) {
          Label("Council: \(note.name)", systemImage: "person.3").font(.subheadline.weight(.semibold))
          Text("Council report").font(.caption.weight(.semibold)).padding(.horizontal, 7).padding(.vertical, 2)
            .background(Palette.panelLight, in: .capsule)
        }
        .foregroundStyle(Palette.muted)

        report
      }
      .padding(14)
      .frame(maxWidth: .infinity, alignment: .leading)
      .panel(radius: 14)
    #endif
  }

  private var report: some View {
    let run = model.council?.runs.first { $0.id == note.run }
    let reviews = run?.reviews ?? []

    return VStack(alignment: .leading, spacing: 12) {
      if let run, run.makesChanges { CouncilWorkers(workers: run.members(.worker)) }

      if reviews.count > 1 {
        #if os(macOS)
          DeskSegments(
            label: "Reviewers", selection: $reviewer, choices: reviews.map { ($0.number, "Reviewer \($0.number)") })
        #else
          Picker("Reviewers", selection: $reviewer) {
            ForEach(reviews) { Text("Reviewer \($0.number)").tag($0.number) }
          }
          .segmentedTabs(reviewer)
        #endif
      }

      let review = reviews.first { $0.number == reviewer } ?? reviews.first
      let text = review?.text ?? message.text

      #if os(macOS)
        if run?.makesChanges == true {
          MarkdownText(text: text)
        } else {
          CouncilReview(id: "\(message.id):\(review?.number ?? 1)", council: note.name, text: text)
        }
      #else
        MarkdownText(text: text)
      #endif

      if let notes = run?.reportNotes, !notes.isEmpty { CouncilNotes(notes: notes) }

      if let run, run.makesChanges { CouncilOutcome(run: run, branch: model.ticket?.branch ?? "this branch") }
    }
  }
}

private struct CouncilNotes: View {
  let notes: [String]

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(VmWords.shared.council)

      ForEach(Array(notes.enumerated()), id: \.offset) { _, note in Text(note) }
    }
    .font(ChatFont.footnote)
    .foregroundStyle(Palette.muted)
    .fixedSize(horizontal: false, vertical: true)
    .textSelection(.enabled)
  }
}

private struct CouncilWorkers: View {
  let workers: [CouncilMember]

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      ForEach(workers) { worker in
        HStack(alignment: .firstTextBaseline, spacing: 8) {
          Text(worker.title).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
          Text(worker.label).font(ChatFont.footnote).foregroundStyle(Palette.muted).lineLimit(1)
          Spacer(minLength: 4)

          if let diff = worker.diff {
            CouncilDiffText(diff: diff)
          } else {
            Text(worker.error ?? worker.state.words).font(ChatFont.footnote)
              .foregroundStyle(worker.error == nil ? Palette.muted : Palette.red).lineLimit(1)
          }
        }
      }
    }
    .padding(12)
    .background(Palette.panelDark, in: .rect(cornerRadius: 12))
  }
}
