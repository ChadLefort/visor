import SwiftUI

enum ContainerColumn: String {
  case name = "Name"
  case host = "Host"
  case status = "Status"
  case image = "Image"
  case ports = "Ports"
  case cpu = "CPU"
  case memory = "Memory"
  case network = "Network"

  var drags: Bool { least != nil }

  fileprivate var least: CGFloat? {
    switch self {
    case .name: 110
    case .image: 80
    default: nil
    }
  }

  fileprivate func ideal(roomy: Bool) -> CGFloat {
    switch self {
    case .name: roomy ? 170 : 120
    case .host: 76
    case .status: roomy ? 150 : 128
    case .image: 96
    case .ports: 56
    case .cpu: roomy ? 125 : 85
    case .memory: 66
    case .network: roomy ? 156 : 160
    }
  }
}

struct ContainerColumns: Equatable {
  struct Sized: Equatable, Identifiable {
    let column: ContainerColumn
    let width: CGFloat

    var id: ContainerColumn { column }
  }

  static let gap: CGFloat = 17
  static let inset: CGFloat = 16
  private static let portsRoom: CGFloat = 1120
  private static let detailRoom: CGFloat = 820
  private static let hostRoom: CGFloat = 600

  let sized: [Sized]

  init(width: CGFloat, showsHost: Bool, dragged: [ContainerColumn: CGFloat]) {
    let roomy = width >= Self.portsRoom
    var columns = [ContainerColumn.name]

    if showsHost, width >= Self.hostRoom { columns.append(.host) }

    if width >= Self.detailRoom { columns += [.status, .image] }

    if roomy { columns.append(.ports) }

    columns += [.cpu, .memory, .network]

    let taken = columns.map { $0.ideal(roomy: roomy) }.reduce(0, +) + Self.gap * CGFloat(columns.count - 1)
    let sharing = columns.filter { $0.least != nil }
    let share = (width - Self.inset * 2 - taken) / CGFloat(sharing.count)
    var room = sharing.map { $0.ideal(roomy: roomy) + share }.reduce(0, +)
    var least = sharing.compactMap(\.least).reduce(0, +)

    sized = columns.map { column in
      let ideal = column.ideal(roomy: roomy)

      guard let narrowest = column.least else { return Sized(column: column, width: ideal) }

      least -= narrowest

      let taken = max(narrowest, min(dragged[column] ?? ideal + share, room - least))

      room -= taken

      return Sized(column: column, width: taken)
    }
  }
}
