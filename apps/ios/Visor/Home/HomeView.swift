import SwiftUI
import VisorKit

extension EnvironmentValues {
  /// Fixed by screens that must hold still, like snapshot tests.
  @Entry var greetingDate: Date? = nil
}

struct HomeView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.greetingDate) private var greetingDate
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var showsUsage = false
  @State private var greetingRoll = Double.random(in: 0..<1)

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
      }
      .frame(maxWidth: .infinity)
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
    .animation(.snappy, value: app.live.status.trouble == nil)
    .ringRefreshable {
      async let shown: Void = app.refresh()
      async let cards: Void = app.homeSources.load(for: app.homeCards, dashboard: app.dashboard)

      _ = await (shown, cards)
    }
    .task(id: [app.viewing?.url ?? ""] + app.homeCards.map(\.id)) {
      while !Task.isCancelled {
        await app.homeSources.load(for: app.homeCards, dashboard: app.dashboard)
        try? await Task.sleep(for: .seconds(60))
      }
    }
    .background(Palette.bg.ignoresSafeArea())
    .safeAreaInset(edge: .bottom) {
      if app.dashboard?.running.isEmpty == false {
        RunningAccessory()
          .padding(.horizontal, MascotButton.inset)
          .padding(.bottom, 6)
          .composerFade()
      }
    }
    .sheet(isPresented: $showsUsage) {
      UsageSheet(all: app.catalog.usage.value ?? [], busy: app.catalog.refreshingUsage) {
        await app.attempt("Couldn't refresh usage") { _ in try await app.catalog.refreshUsage() }
      }
      .failureAlert()
    }
    .toolbar {
      ToolbarItem(placement: .topBarLeading) {
        Button("Sidebar", systemImage: "sidebar.left") {
          withAnimation(.snappy) { app.sidebarOpen = true }
        }
      }

      if let shown = app.viewing ?? app.shownInstance {
        let displayed = app.switchingTo ?? shown

        ToolbarItem(placement: .principal) {
          Menu {
            if app.group.members.count > 1 {
              VisorSwitchMenuItems(members: app.group.members, shown: shown)
            } else if app.viewing != nil {
              Button("Back to \(app.homeName ?? "your Visor")", systemImage: "arrow.uturn.backward") {
                app.switchHome()
              }
            }
          } label: {
            HStack(spacing: 8) {
              InstanceBadge(instance: displayed, size: 22)
              Text(displayed.name).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)

              if app.switchingTo != nil {
                ProgressView().controlSize(.mini)
              } else {
                Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Palette.dim)
              }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
          }
          .accessibilityLabel(
            app.switchingTo.map { "Switching to \($0.name)" }
              ?? (app.viewing != nil ? "Showing \(shown.name)" : "Switch Visor, \(shown.name)")
          )
          .sensoryFeedback(.selection, trigger: app.shownInstance?.url)
        }
      }

      if let percent = app.catalog.defaultUsage?.primary?.percentage {
        ToolbarItem(placement: .topBarTrailing) {
          // A plain view keeps its number; a toolbar button would draw it as a one-color symbol.
          Ring(percent: percent, color: RingChip.usage(percent))
            .overlay {
              Text("\(Int(percent.rounded()))")
                .font(.system(size: 11, weight: .bold, design: .rounded))
                .foregroundStyle(Palette.text)
            }
            .frame(width: 28, height: 28)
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
  }

  private var greeting: some View {
    VStack(spacing: 14) {
      Button {
        app.openMascot()
      } label: {
        MascotMark(look: app.homeEye.look).frame(width: 112)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Talk to Visor")

      TypedText(text: salutation, size: 32)
        .task(id: salutation) {
          if !TypedText.typedOnce && !reduceMotion { await app.homeEye.readAlong(salutation.count) }
        }

      if let weather = app.homeSources.weather {
        Label(weather.line, systemImage: weather.symbol)
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
      }

      if !app.live.needs.rows.isEmpty {
        Label(
          app.live.needs.rows.count == 1 ? "1 thing needs you." : "\(app.live.needs.rows.count) things need you.",
          systemImage: NeedKind.approval.symbol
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
    let date = greetingDate ?? .now
    let calendar = Calendar.current
    let hour = calendar.component(.hour, from: date)
    let weekday = calendar.component(.weekday, from: date) - 1

    return Greeting.line(
      hour: hour, weekday: weekday, name: app.owner?.firstName, roll: greetingDate == nil ? greetingRoll : 0)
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

struct RunningAccessory: View {
  @Environment(AppModel.self) private var app
  @State private var listing = false

  var body: some View {
    let running = app.dashboard?.running ?? []

    if let item = running.first {
      HStack(spacing: 10) {
        LoadingRing(size: .small)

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
              LoadingRing(size: .small)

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
      .onChange(of: running.isEmpty) { _, empty in if empty { dismiss() } }
    }
    .drawer()
    .failureAlert()
  }
}
