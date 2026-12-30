import SwiftUI
import VisorKit

struct HomeView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.paneCue) private var paneCue
  @State private var showsLimits = false

  var body: some View {
    ScrollView {
      VStack(spacing: 24) {
        greeting.padding(.top, HomeEye.gap).zIndex(app.start.flying ? 1 : 0)

        ForEach(app.homeProblems, id: \.self) { problem in
          Label(problem, systemImage: "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(Palette.yellow)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .panel(radius: 12)
        }

        ForEach(HomeGrid.shown(app.homeCards, off: app.viewsOff)) { card in HomeCardView(card: card) }
      }
      .frame(maxWidth: .infinity)
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
    .animation(.snappy, value: app.live.status.trouble == nil)
    .ringRefreshable { await app.refresh() }
    .followsHomeSources()
    .background { HomeBackground() }
    .safeAreaInset(edge: .bottom) {
      if app.dashboard?.running.isEmpty == false {
        RunningAccessory()
          .padding(.horizontal, MascotButton.inset)
          .padding(.bottom, 6)
          .composerFade()
      }
    }
    .sheet(isPresented: $showsLimits) {
      UsageSheet(UsageAccounts(app)) {
        showsLimits = false
        app.path.append(.usage)
      }
      .failureAlert()
    }
    .toolbar {
      let corner = app.homeSources.usageCorner(app.dashboard)

      ToolbarItem(placement: .topBarLeading) {
        Button("Sidebar", systemImage: "sidebar.left") {
          withAnimation(.snappy) { app.sidebarOpen = true }
        }
      }

      if corner == .topLeft {
        ToolbarItem(placement: .topBarLeading) { HomeRingButton { showsLimits = true } }
          .sharedBackgroundVisibility(.hidden)
      }

      if let shown = app.viewing ?? app.shownInstance {
        let displayed = app.switchingTo ?? shown

        ToolbarItem(placement: .principal) {
          Menu {
            PaneMenuItems()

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
              Text(displayed.name).font(.subheadline.weight(.semibold)).lineLimit(1).paneTitle()

              if app.switchingTo != nil {
                LoadingRing(size: .mini)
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
      } else if paneCue != nil {
        ToolbarItem(placement: .principal) {
          Text(Place.home.title)
            .font(.subheadline.weight(.semibold))
            .lineLimit(1)
            .paneTitle()
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .paneHeading()
        }
      }

      if corner == .topRight {
        ToolbarItem(placement: .topBarTrailing) { HomeRingButton { showsLimits = true } }
          .sharedBackgroundVisibility(.hidden)
      }
    }
  }

  private var greeting: some View {
    HomeGreeting {
      HomeEye(covered: app.mascot != nil || app.paletteOpen || showsLimits)
    } summary: {
      HomeWeatherLine(font: .subheadline)

      if !app.live.needs.rows.isEmpty {
        Label(Greeting.needs(app.live.needs.rows.count), systemImage: NeedKind.approval.symbol)
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .labelStyle(TintedIconLabel(tint: Palette.yellow))
      } else if app.dashboard != nil {
        Text("Nothing needs you.").font(.subheadline).foregroundStyle(Palette.muted)
      }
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
        LoadingRing(size: .small, calm: true)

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
            .glassButton()
            .buttonBorderShape(.circle)
        }
      }
      .padding(.leading, 14)
      .padding(.trailing, 6)
      .padding(.vertical, 6)
      .contentShape(.rect)
      .controlGlass(in: .capsule)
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
              LoadingRing(size: .small, calm: true)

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
            .glassButton()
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
