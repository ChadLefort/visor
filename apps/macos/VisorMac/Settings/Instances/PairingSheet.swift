import SwiftUI
import VisorKit

struct PairingSheet<Pending: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let side: PairingSide?
  let asked: Bool
  @ViewBuilder let pending: Pending
  @State private var submission = Submission()

  var body: some View {
    DeskSheet(message?.title ?? Pairing.title, width: 440) {
      if let side, let message { confirmation(side, message) } else { pending }
    } actions: {
      if side?.finished == true {
        Button("Done") { dismiss() }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
      } else if let side, side.state == .confirm {
        let words = Pairing.words(side, asked: asked)

        Button(words.dismiss) { dismiss() }.keyboardShortcut(.cancelAction).disabled(submission.sending)
        Button(words.accept) { submission.run { try await answer(side, asked ? .match : .approve) } }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .disabled(submission.sending)
      } else {
        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
      }
    }
    .onChange(of: side?.state) { if $1 == .linked { Task { await linked() } } }
    .onDisappear(perform: close)
  }

  private var message: Pairing.Message? { side.map { Pairing.message($0, asked: asked) } }

  @ViewBuilder
  private func confirmation(_ side: PairingSide, _ message: Pairing.Message) -> some View {
    if side.state == .confirm, let code = side.spacedCode {
      HStack(alignment: .top, spacing: Space.md) {
        InstanceBadge(name: side.name, icon: side.icon, color: side.color, size: 40)
        Text(message.code).fixedSize(horizontal: false, vertical: true)
      }

      Text(code)
        .font(.mono(34, weight: .semibold))
        .foregroundStyle(Palette.text)
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, minHeight: 84)
        .background(Palette.panelLight, in: .rect(cornerRadius: Space.rowRadius))
        .accessibilityLabel("Code \(code.filter(\.isNumber).map(String.init).joined(separator: " "))")

      Text(message.body).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
    } else {
      HStack(alignment: .center, spacing: Space.md) {
        InstanceBadge(name: side.name, icon: side.icon, color: side.color, size: 40)
        Text(message.body).fixedSize(horizontal: false, vertical: true)
        if side.state == .waiting { LoadingRing(size: .small) }
      }
    }

    if let problem = side.error ?? submission.problem {
      Text(problem).foregroundStyle(Palette.red).fixedSize(horizontal: false, vertical: true)
    }
  }

  private func answer(_ side: PairingSide, _ answer: VisorClient.PairingAnswer) async throws {
    let client = try app.ownClient()

    app.queries(for: client).set(Pairing.view, try await client.answerPairing(side.id, answer))
  }

  private func linked() async {
    if let client = app.homeClient { app.queries(for: client).invalidate(SharingService.view.key) }

    await app.group.load()
  }

  private func close() {
    guard let side else { return }

    Task { try? await answer(side, !asked && side.state == .confirm ? .deny : .cancel) }
  }
}

struct IncomingPairing: View {
  @Environment(AppModel.self) private var app
  @State private var closed: String?

  private var queries: QueryStore? { app.homeClient.map { app.queries(for: $0) } }

  var body: some View {
    let sharing = queries?[SharingService.view]
    let incoming = queries?[Pairing.view].value?.incoming.first { $0.id != closed }

    Color.clear
      .allowsHitTesting(false)
      .accessibilityHidden(true)
      .task(id: app.homeClient?.server.origin) { await sharing?.watch() }
      .followsPairing(while: sharing?.value?.enabled == true)
      .sheet(item: Binding(get: { incoming }, set: { if $0 == nil { closed = incoming?.id } })) {
        PairingSheet(side: $0, asked: false) { EmptyView() }
      }
  }
}

private struct PairingPoll: Equatable {
  let origin: URL?
  let every: Duration
  let on: Bool
}

private struct FollowsPairing: ViewModifier {
  @Environment(AppModel.self) private var app
  let on: Bool

  func body(content: Content) -> some View {
    let pairing = app.homeClient.map { app.queries(for: $0)[Pairing.view] }
    let every = pairing?.value?.pollEvery ?? .seconds(5)

    content.task(id: PairingPoll(origin: app.homeClient?.server.origin, every: every, on: on)) {
      if on { await pairing?.poll(every: every, while: true) }
    }
  }
}

extension View {
  func followsPairing(while on: Bool) -> some View { modifier(FollowsPairing(on: on)) }
}
