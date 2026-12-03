import VisorKit

nonisolated extension CalendarIcon {
  var symbol: String {
    switch self {
    case .calendar: "calendar"
    case .cake: "birthday.cake"
    case .trash: "trash"
    case .recycle: "arrow.3.trianglepath"
    case .party: "party.popper"
    case .users: "person.2"
    case .user: "person"
    case .briefcase: "briefcase"
    case .school: "graduationcap"
    case .trophy: "trophy"
    case .plane: "airplane"
    case .health: "stethoscope"
    case .pet: "pawprint"
    case .receipt: "receipt"
    case .church: "building.columns"
    }
  }
}
