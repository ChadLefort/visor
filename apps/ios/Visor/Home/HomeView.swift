import SwiftUI
import VisorKit

/// Sentinel's greeting, what needs the owner, and the composer that starts a chat.
struct HomeView: View {
  @Environment(AppModel.self) private var app
  @State private var showsUsage = false
  @State private var eye = SentinelEye()
  @FocusState private var typing: Bool

  var body: some View {
    ScrollView {
      VStack(spacing: 24) {
        greeting.padding(.top, 8)

        if let problem = app.live.problem {
          Label(problem, systemImage: "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(Palette.yellow)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .panel(radius: 12)
        }

        ForEach(HomeGrid.phoneOrder(app.homeCards)) { card in HomeCardView(card: card) }

        if app.dashboard != nil {
          NavigationLink(value: Route.customizeHome) {
            Label("Customize Home", systemImage: "slider.horizontal.3").font(.subheadline.weight(.medium))
          }
          .buttonStyle(.glass)
          .tint(Palette.muted)
        }

      }
      // Full width even when nothing needs the owner, so the background reaches both edges.
      .frame(maxWidth: .infinity)
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .scrollDismissesKeyboard(.immediately)
    .safeAreaInset(edge: .top) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
    .animation(.snappy, value: app.live.status.trouble == nil)
    .refreshable {
      async let shown: Void = app.refresh()
      async let cards: Void = app.homeSources.load(for: app.homeCards, dashboard: app.dashboard)

      _ = await (shown, cards)
    }
    // What the cards read beside the dashboard, again as Beszel and the weather move on.
    .task(id: [app.viewing?.url ?? ""] + app.homeCards.map(\.id)) {
      while !Task.isCancelled {
        await app.homeSources.load(for: app.homeCards, dashboard: app.dashboard)
        try? await Task.sleep(for: .seconds(60))
      }
    }
    .simultaneousGesture(TapGesture().onEnded { typing = false })
    .background(Palette.bg.ignoresSafeArea())
    .safeAreaInset(edge: .bottom) {
      VStack(spacing: 8) {
        if app.dashboard?.running.isEmpty == false { RunningAccessory() }
        NewChatComposer(focused: $typing) { eye.follow($0) }
      }
      // The tab bar floats 21 points in from each side, measured on an iPhone 17; the composer lines up with it.
      .padding(.horizontal, 21)
      .padding(.bottom, 6)
    }
    .sheet(isPresented: $showsUsage) { UsageSheet(all: app.catalog.usage).failureAlert() }
    .toolbar {
      ToolbarItem(placement: .topBarLeading) {
        Button("Sidebar", systemImage: "sidebar.left") {
          withAnimation(.snappy) { app.sidebarOpen = true }
        }
      }

      // Another linked instance shown across the app, with the way back to this phone's own.
      if let instance = app.viewing {
        ToolbarItem(placement: .principal) {
          Menu {
            Button("Back to \(app.homeName ?? "your Visor")", systemImage: "arrow.uturn.backward") { app.switchHome() }
          } label: {
            HStack(spacing: 8) {
              InstanceBadge(instance: instance, size: 22)
              Text(instance.name).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
              Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Palette.dim)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
          }
          .accessibilityLabel("Showing \(instance.name)")
        }
      }

      if let usage = app.catalog.defaultUsage, let percent = usage.primary?.percentage {
        ToolbarItem(placement: .topBarTrailing) {
          // A plain view keeps its number; a toolbar button would draw it as a one-color symbol.
          RingBadge(percent: percent, color: RingChip.usage(percent))
            .frame(width: 44, height: 44)
            .glassEffect(Palette.glass.interactive(), in: .circle)
            .onTapGesture { showsUsage = true }
            .accessibilityElement()
            .accessibilityLabel("Usage \(Int(percent))%")
            .accessibilityAddTraits(.isButton)
        }
        .sharedBackgroundVisibility(.hidden)
      }

    }
    .toolbarTitleDisplayMode(.inline)
    .paletteButton()
  }

  private var greeting: some View {
    VStack(spacing: 14) {
      Button {
        app.sentinelOpen = true
      } label: {
        SentinelMark(look: eye.look).frame(width: 112)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Talk to Visor")

      // Sentinel reads its greeting as it types out, then watches what the owner types.
      TypedText(text: salutation, size: 32)
        .task(id: salutation) { await eye.readAlong(salutation.count) }

      if let weather = app.homeSources.weather {
        Label(weather.line, systemImage: weather.symbol)
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
      }

      if !app.needRows.isEmpty {
        Label(
          app.needRows.count == 1 ? "1 thing needs you." : "\(app.needRows.count) things need you.",
          systemImage: "checkmark.shield"
        )
        .font(.subheadline)
        .foregroundStyle(Palette.muted)
        .labelStyle(TintedIconLabel(tint: Palette.yellow))
      } else if app.dashboard != nil {
        Text("Nothing needs you.").font(.subheadline).foregroundStyle(Palette.muted)
      }
    }
  }

  private var salutation: String {
    let hour = Calendar.current.component(.hour, from: .now)
    let part = hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening"

    return app.owner.map { "\(part), \($0.firstName)" } ?? part
  }
}

struct TintedIconLabel: LabelStyle {
  let tint: Color

  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 6) {
      configuration.icon.foregroundStyle(tint)
      configuration.title
    }
  }
}

/// One thing that needs the owner, in the server's words, with its main action as a button.
struct NeedRowView: View {
  @Environment(AppModel.self) private var app
  let row: NeedRow
  @State private var acted = 0

  var body: some View {
    HStack(spacing: 12) {
      Button {
        app.openNeed(row)
      } label: {
        HStack(spacing: 12) {
          NeedIcon(kind: row.need)

          VStack(alignment: .leading, spacing: 2) {
            Text(row.title).font(.body).foregroundStyle(Palette.text).lineLimit(2)
            Text([row.ref, row.detail].compactMap { $0 }.joined(separator: " · "))
              .font(.footnote).foregroundStyle(Palette.dim).lineLimit(2)
          }

          Spacer(minLength: 0)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("need-row")

      if let action = row.primary, action.id != "done" {
        Button(action.label) { app.act(action, on: row) }
          .font(.subheadline.weight(.semibold))
          .buttonStyle(.glass)
          .controlSize(.small)
          .tint(Palette.accent)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 11)
    .contextMenu {
      ForEach(row.actions.filter { $0.id != "done" }, id: \.id) { action in
        Button(action.label) { app.act(action, on: row) }
      }
    }
  }
}

/// A Needs you row's mark, by what it is.
struct NeedIcon: View {
  let kind: NeedKind

  var body: some View {
    Image(systemName: symbol).font(.system(size: 15, weight: .medium)).foregroundStyle(color).frame(
      width: 20, height: 20)
  }

  private var symbol: String {
    switch kind {
    case .approval: "checkmark.shield"
    case .blocked: "exclamationmark.circle"
    case .question: "questionmark.bubble"
    case .event: "calendar"
    case .todo: "checkmark.square"
    case .review: "eye"
    case .other: "info.circle"
    }
  }

  private var color: Color {
    switch kind {
    case .approval, .question: Palette.yellow
    case .blocked: Palette.red
    case .event, .review: Palette.blue
    case .todo: Palette.accent
    case .other: Palette.muted
    }
  }
}

/// What's running, above Home's composer: one run with Stop, or the latest of several with how many
/// more, which opens them all.
struct RunningAccessory: View {
  @Environment(AppModel.self) private var app
  @State private var listing = false

  var body: some View {
    let running = app.dashboard?.running ?? []

    if let item = running.first {
      HStack(spacing: 10) {
        ProgressView().controlSize(.small).tint(Palette.accent)

        VStack(alignment: .leading, spacing: 0) {
          Text(item.summary).font(.subheadline.weight(.semibold)).lineLimit(1)

          if !item.runningDetail.isEmpty {
            Text(item.runningDetail).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
          }
        }

        Spacer(minLength: 0)

        if running.count > 1 {
          Text("+\(running.count - 1)")
            .font(.subheadline.weight(.semibold).monospacedDigit())
            .foregroundStyle(Palette.accent)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
        } else {
          Button("Stop", systemImage: "stop.fill") { app.stop(item.key) }
            .labelStyle(.iconOnly)
            .buttonStyle(.glass)
            .buttonBorderShape(.circle)
        }
      }
      .padding(.leading, 14)
      .padding(.trailing, 6)
      .padding(.vertical, 6)
      .contentShape(.rect)
      .glassEffect(Palette.glass.interactive(), in: .capsule)
      .onTapGesture {
        if running.count > 1 { listing = true } else { app.path.append(.conversation(item.key)) }
      }
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier("running-accessory")
      .sheet(isPresented: $listing) { RunningSheet() }
    }
  }
}

/// Every run going now, each opening its conversation and with its own Stop.
private struct RunningSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    let running = app.dashboard?.running ?? []

    NavigationStack {
      List(running) { item in
        HStack(spacing: 10) {
          Button {
            dismiss()
            app.path.append(.conversation(item.key))
          } label: {
            HStack(spacing: 10) {
              ProgressView().controlSize(.small).tint(Palette.accent)

              VStack(alignment: .leading, spacing: 1) {
                Text(item.summary).foregroundStyle(Palette.text).lineLimit(1)

                if !item.runningDetail.isEmpty {
                  Text(item.runningDetail).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
                }
              }

              Spacer(minLength: 0)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)

          Button("Stop", systemImage: "stop.fill") { app.stop(item.key) }
            .labelStyle(.iconOnly)
            .buttonStyle(.glass)
            .buttonBorderShape(.circle)
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("\(running.count) running")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      // Once the last one stops, there's nothing left to list.
      .onChange(of: running.isEmpty) { _, empty in if empty { dismiss() } }
    }
    .presentationDetents([.medium, .large])
    .failureAlert()
  }
}

extension Ticket {
  /// A run's key and stage; a chat has neither, and an empty line would push its title off centre.
  fileprivate var runningDetail: String {
    [shownKey, isChat ? nil : stageName].compactMap { $0 }.joined(separator: " · ")
  }
}
