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

        if let problem = app.problem {
          Label(problem, systemImage: "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(Palette.yellow)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .panel(radius: 12)
        } else if app.dashboard == nil {
          ProgressView().tint(Palette.accent)
        }

        if !app.needRows.isEmpty { NeedsYouCard() }

      }
      // Full width even when nothing needs the owner, so the background reaches both edges.
      .frame(maxWidth: .infinity)
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .scrollDismissesKeyboard(.immediately)
    .refreshable { app.wake() }
    .simultaneousGesture(TapGesture().onEnded { typing = false })
    .background(Palette.bg.ignoresSafeArea())
    .safeAreaInset(edge: .bottom) {
      VStack(spacing: 8) {
        if app.dashboard?.running.isEmpty == false { RunningAccessory() }
        NewChatComposer(focused: $typing) { eye.follow($0) }
      }
      .padding(.horizontal, 12)
      .padding(.bottom, 6)
    }
    .sheet(isPresented: $showsUsage) { UsageSheet(all: app.usage).failureAlert() }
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

      if let usage = app.defaultUsage, let percent = usage.primary?.percentage {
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

      if let weather = app.weather {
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

/// The first few things that need the owner, each with its next step when it has one.
struct NeedsYouCard: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    VStack(spacing: 0) {
      NavigationLink(value: Route.needsYou) {
        HStack {
          Text("Needs you").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
          Spacer()
          Text("All \(app.needRows.count)").font(.subheadline.weight(.medium)).foregroundStyle(Palette.accent)
          Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.accent)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
      }
      .buttonStyle(.plain)

      ForEach(app.needRows.prefix(3)) { row in
        Divider().overlay(Palette.borderSubtle)
        NeedRowView(row: row)
      }
    }
    .panel()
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
        if let key = row.conversation {
          app.path.append(.conversation(key))
        } else if let instance = row.instance, let key = row.linkedKey {
          app.path.append(.linked(key, LinkMember(url: instance.url, name: instance.name)))
        }
      } label: {
        HStack(spacing: 12) {
          NeedIcon(kind: row.kind)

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
  let kind: String

  var body: some View {
    Image(systemName: symbol).font(.system(size: 15, weight: .medium)).foregroundStyle(color).frame(
      width: 20, height: 20)
  }

  private var symbol: String {
    switch kind {
    case "approval": "checkmark.shield"
    case "blocked": "exclamationmark.circle"
    case "question": "questionmark.bubble"
    case "event": "calendar"
    case "todo": "checkmark.square"
    case "review": "eye"
    default: "info.circle"
    }
  }

  private var color: Color {
    switch kind {
    case "approval", "question": Palette.yellow
    case "blocked": Palette.red
    case "event", "review": Palette.blue
    case "todo": Palette.accent
    default: Palette.muted
    }
  }
}
