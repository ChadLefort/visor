import SwiftUI
import VisorKit

struct ContainerFilterBar: View {
  @Binding var narrowing: ContainerNarrowing
  let items: [ContainerItem]
  var hosts: [ContainerSystemRef] = []

  var body: some View {
    let unhealthyCount = items.filter { $0.health == .unhealthy }.count
    let updatableCount = items.filter(\.updatable).count
    let stoppedCount = items.filter { ServerText.isContainerStopped($0.status) }.count

    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        Image(systemName: "magnifyingglass")
          .font(.footnote)
          .foregroundStyle(Palette.dim)
          .accessibilityHidden(true)
        TextField("Filter containers, images, ports…", text: $narrowing.query)
          .verbatimInput()
          .font(.subheadline)
        if !narrowing.query.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { narrowing.query = "" }
            .labelStyle(.iconOnly)
            .foregroundStyle(Palette.dim)
            .buttonStyle(.plain)
        }
      }
      .padding(.horizontal, 10)
      .padding(.vertical, 8)
      .background(Palette.panelDark, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

      ScrollView(.horizontal) {
        HStack(spacing: 8) {
          Menu {
            Picker("Sort", selection: $narrowing.sort) {
              ForEach(ContainerSort.allCases) { option in
                Text(option.title).tag(option)
              }
            }
          } label: {
            Label("Sort: \(narrowing.sort.title)", systemImage: "arrow.up.arrow.down")
              .font(.caption.weight(.medium))
              .foregroundStyle(Palette.text)
              .padding(.horizontal, 10)
              .padding(.vertical, 6)
              .background(Palette.panelDark, in: Capsule())
          }

          if hosts.count > 1 {
            Menu {
              Button("All hosts") { narrowing.hostId = nil }
              ForEach(hosts) { host in
                Button(host.name) { narrowing.hostId = host.id }
              }
            } label: {
              let label = hosts.first { $0.id == narrowing.hostId }?.name ?? "All hosts"
              Label(label, systemImage: "server.rack")
                .font(.caption.weight(.medium))
                .foregroundStyle(narrowing.hostId == nil ? Palette.text : Palette.accent)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Palette.panelDark, in: Capsule())
            }
          }

          if unhealthyCount > 0 || updatableCount > 0 || stoppedCount > 0 {
            filterChip(.all, label: "All (\(items.count))")
          }

          if unhealthyCount > 0 {
            filterChip(.unhealthy, label: "Unhealthy (\(unhealthyCount))", danger: true)
          }

          if updatableCount > 0 {
            filterChip(.updatable, label: "Updates (\(updatableCount))")
          }

          if stoppedCount > 0 {
            filterChip(.stopped, label: "Stopped (\(stoppedCount))")
          }
        }
      }
      .scrollIndicators(.hidden)
      .scrollEdgeFades(.horizontal)
    }
    .padding(.vertical, 2)
  }

  private func filterChip(_ choice: ContainerFilter, label: String, danger: Bool = false) -> some View {
    let active = narrowing.filter == choice
    let tint: Color = danger ? Palette.red : Palette.accent

    return Button(label) {
      narrowing.filter = active && choice != .all ? .all : choice
    }
    .font(.caption.weight(.medium))
    .foregroundStyle(active ? tint : (danger ? Palette.red : Palette.muted))
    .padding(.horizontal, 10)
    .padding(.vertical, 6)
    .background(active ? tint.opacity(0.14) : Palette.panelDark, in: Capsule())
    .buttonStyle(.plain)
  }
}

struct ServerContainerRow: View {
  let item: ContainerItem
  let busiest: Double
  var showHost = false

  private var cpuShare: Double {
    min(1, max(0.02, item.cpu / max(busiest, 1)))
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 7) {
        Circle()
          .fill(ServerState.healthColor(item.health))
          .frame(width: 7, height: 7)
          .accessibilityLabel(ServerText.containerHealth(item.health))

        Text(item.name)
          .font(.mono(13, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)

        if item.updatable {
          Image(systemName: "arrow.up.circle.fill")
            .font(.caption)
            .foregroundStyle(Palette.teal)
            .accessibilityLabel("Image update available")
        }

        Spacer(minLength: 4)

        Text(ServerText.bytes(item.memory))
          .font(.mono(12))
          .foregroundStyle(Palette.muted)
      }

      if showHost || item.status != nil || item.image != nil {
        HStack(spacing: 6) {
          if showHost {
            Text(item.systemName)
              .font(.caption2.weight(.medium))
              .foregroundStyle(Palette.text)
              .padding(.horizontal, 6)
              .padding(.vertical, 2)
              .background(Palette.panelDark, in: Capsule())
          }

          if let status = item.status, !status.isEmpty {
            Text(status)
              .font(.caption)
              .foregroundStyle(item.health == .unhealthy ? Palette.red : Palette.muted)
              .lineLimit(1)
          }

          if let image = item.image, !image.isEmpty {
            Text(ServerText.shortImage(image))
              .font(.mono(10))
              .foregroundStyle(Palette.dim)
              .lineLimit(1)
          }
        }
      }

      HStack(spacing: 10) {
        GeometryReader { geometry in
          ZStack(alignment: .leading) {
            RoundedRectangle(cornerRadius: 3, style: .continuous)
              .fill(Palette.borderSubtle)
            RoundedRectangle(cornerRadius: 3, style: .continuous)
              .fill(ServerState.seriesFirst)
              .frame(width: max(3, geometry.size.width * cpuShare))
          }
        }
        .frame(height: 6)

        Text(ServerText.containerCPU(item.cpu))
          .font(.mono(11))
          .foregroundStyle(Palette.text)
          .monospacedDigit()
          .frame(width: 42, alignment: .trailing)

        Text("↓ \(ServerText.rate(item.recv))  ↑ \(ServerText.rate(item.sent))")
          .font(.mono(11))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
      }

      if let ports = item.ports, !ports.isEmpty {
        Text("Ports \(ports)")
          .font(.mono(10))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
      }
    }
    .padding(.vertical, 3)
  }
}
