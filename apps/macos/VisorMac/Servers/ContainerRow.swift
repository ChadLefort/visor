import SwiftUI
import VisorKit

struct ContainersHeader: View {
  static let height: CGFloat = 28
  let columns: ContainerColumns
  @Binding var dragged: [ContainerColumn: CGFloat]
  @State private var start: CGFloat?

  var body: some View {
    HStack(spacing: ContainerColumns.gap) {
      ForEach(columns.sized) { sized in
        Text(sized.column.rawValue).padding(.leading, 2).frame(width: sized.width, alignment: .leading)
          .overlay(alignment: .trailing) {
            if sized != columns.sized.last { divider(after: sized) }
          }
      }
    }
    .foregroundStyle(Color(nsColor: .headerTextColor))
    .padding(.horizontal, ContainerColumns.inset)
    .frame(minWidth: 0, maxWidth: .infinity, minHeight: Self.height, maxHeight: Self.height, alignment: .leading)
    .overlay(alignment: .bottom) { ContainerLine() }
    .accessibilityHidden(true)
  }

  private func divider(after sized: ContainerColumns.Sized) -> some View {
    Rectangle().fill(.primary.opacity(0.17)).frame(width: 1, height: 16)
      .frame(width: 9, height: Self.height)
      .contentShape(.rect)
      .pointerStyle(sized.column.drags ? .columnResize : nil)
      .gesture(
        DragGesture(minimumDistance: 1, coordinateSpace: .global)
          .onChanged { drag in
            let from = start ?? sized.width

            start = from
            dragged[sized.column] = from + drag.translation.width
          }
          .onEnded { _ in start = nil },
        isEnabled: sized.column.drags
      )
      .offset(x: ContainerColumns.gap / 2 + 4.5)
  }
}

struct ContainerLine: View {
  var body: some View { Rectangle().fill(Color(nsColor: .separatorColor)).frame(height: 1) }
}

struct ContainerRow: View, Equatable {
  let item: ContainerItem
  let share: Double
  let columns: ContainerColumns

  var body: some View {
    HStack(spacing: ContainerColumns.gap) {
      ForEach(columns.sized) { sized in
        cell(sized.column).frame(width: sized.width, alignment: sized.column.edge)
      }
    }
    .padding(.horizontal, ContainerColumns.inset)
    .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .contentShape(.rect)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(item.name)
    .accessibilityValue(spoken)
  }

  @ViewBuilder
  private func cell(_ column: ContainerColumn) -> some View {
    switch column {
    case .name: ContainerName(name: item.name, health: item.health, updatable: item.updatable)
    case .cpu: ContainerLoad(text: item.text(column), share: share)
    case .host, .status, .image, .ports, .memory, .network:
      ContainerText(column: column, text: item.text(column), hint: item.hint(column), warns: item.health == .unhealthy)
    }
  }

  private var spoken: String {
    let rest = columns.sized.map(\.column).filter { $0 != .name }
      .map { "\($0.rawValue) \(item.text($0))" }
    let update = item.updatable ? [ContainerName.update] : []

    return ([ServerText.containerHealth(item.health)] + update + rest).joined(separator: ", ")
  }
}

private struct ContainerName: View, Equatable {
  static let update = "Image update available"
  let name: String
  let health: ContainerHealth
  let updatable: Bool

  var body: some View {
    HStack(spacing: Space.xs) {
      Circle().fill(ServerState.healthColor(health)).frame(width: 8, height: 8)
      Text(name).font(.mono(.caption)).foregroundStyle(Palette.text)

      if updatable {
        Image(systemName: "arrow.up.circle.fill").foregroundStyle(Palette.teal).help(Self.update)
      }
    }
  }
}

private struct ContainerLoad: View, Equatable {
  let text: String
  let share: Double

  var body: some View {
    HStack(spacing: Space.xs) {
      SegmentedBar(fraction: share, tint: Palette.teal).frame(maxWidth: 77)
      Text(text).foregroundStyle(Palette.text).monospacedDigit().fixedSize()
    }
  }
}

private struct ContainerText: View, Equatable {
  let column: ContainerColumn
  let text: String
  let hint: String
  let warns: Bool

  var body: some View {
    switch column {
    case .status: Text(text).foregroundStyle(warns ? Palette.red : Palette.muted).help(hint)
    case .image: Text(text).font(.mono(.caption)).foregroundStyle(Palette.dim).truncationMode(.middle).help(hint)
    case .ports: Text(text).foregroundStyle(Palette.dim).monospacedDigit().help(hint)
    case .memory, .network: Text(text).foregroundStyle(Palette.text).monospacedDigit()
    case .name, .host, .cpu: Text(text).foregroundStyle(Palette.muted)
    }
  }
}

extension ContainerColumn {
  fileprivate var edge: Alignment { self == .memory || self == .network ? .trailing : .leading }
}

extension ContainerItem {
  fileprivate func text(_ column: ContainerColumn) -> String {
    switch column {
    case .name: name
    case .host: systemName
    case .status: status ?? ""
    case .image: image.map(ServerText.shortImage) ?? ""
    case .ports: ports ?? "–"
    case .cpu: ServerText.containerCPU(cpu)
    case .memory: ServerText.bytes(memory)
    case .network: "↓ \(ServerText.rate(recv))  ↑ \(ServerText.rate(sent))"
    }
  }

  fileprivate func hint(_ column: ContainerColumn) -> String {
    switch column {
    case .status: status ?? ""
    case .image: image ?? ""
    case .ports: ports ?? ""
    case .name, .host, .cpu, .memory, .network: ""
    }
  }
}
