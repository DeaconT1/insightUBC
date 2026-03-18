import type { StoredRoomsByBuilding } from "../storage/schema";

export type Building = {
	id: string;
	name: string;
	address: string;
	lat: number;
	lon: number;
};

export type BuildingPayload = Omit<Building, "id">;
export type Room = StoredRoomsByBuilding[string][number];
export type RoomPayload = Omit<Room, "id">;
type PagedRooms = { items: Room[]; total: number };
type UpsertBuildingResult = { created: boolean; building: Building };

export interface BuildingService {
	listBuildings(limit: number, offset: number): Promise<{ items: Building[]; total: number }>;
	getBuilding(id: string): Promise<Building | null>;
	listRooms(buildingId: string, limit: number, offset: number): Promise<PagedRooms>;
	getRoom(buildingId: string, roomId: string): Promise<Room | null>;
	upsertRoom(buildingId: string, roomId: string, payload: RoomPayload): Promise<{ created: boolean; room: Room }>;
	deleteRoom(buildingId: string, roomId: string): Promise<Room | null>;
	upsertBuilding(id: string, payload: BuildingPayload): Promise<UpsertBuildingResult>;
	deleteBuilding(id: string): Promise<(Building & { deletedRooms: number }) | null>;
	getAllBuildings(): Promise<Building[]>;
	getAllRoomsByBuilding(): Promise<StoredRoomsByBuilding>;
	replaceAllBuildingsAndRooms(buildings: Building[], roomsByBuilding: StoredRoomsByBuilding): Promise<void>;
}

export class EmptyBuildingService implements BuildingService {
	private readonly buildings = new Map<string, Building>();
	private readonly roomsByBuilding = new Map<string, StoredRoomsByBuilding[string]>();

	public constructor(initialBuildings: Building[] = [], initialRoomsByBuilding: StoredRoomsByBuilding = {}) {
		for (const building of initialBuildings) {
			this.buildings.set(building.id, { ...building });
		}
		for (const [buildingId, rooms] of Object.entries(initialRoomsByBuilding)) {
			this.roomsByBuilding.set(
				buildingId,
				rooms.map((room) => ({ ...room }))
			);
		}
	}

	public async listBuildings(limit: number, offset: number): Promise<{ items: Building[]; total: number }> {
		const sorted = [...this.buildings.values()].sort((left, right) =>
			left.id < right.id ? -1 : left.id > right.id ? 1 : 0
		);
		return {
			items: sorted.slice(offset, offset + limit).map((building) => ({ ...building })),
			total: sorted.length,
		};
	}

	public async getBuilding(id: string): Promise<Building | null> {
		const building = this.buildings.get(id);
		return building ? { ...building } : null;
	}

	public async listRooms(buildingId: string, limit: number, offset: number): Promise<PagedRooms> {
		const rooms = this.roomsByBuilding.get(buildingId) ?? [];
		const sorted = rooms
			.map((room) => ({ ...room }))
			.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
		return {
			items: sorted.slice(offset, offset + limit),
			total: sorted.length,
		};
	}

	public async getRoom(buildingId: string, roomId: string): Promise<Room | null> {
		const room = (this.roomsByBuilding.get(buildingId) ?? []).find((candidate) => candidate.id === roomId);
		return room ? { ...room } : null;
	}

	public async upsertRoom(
		buildingId: string,
		roomId: string,
		payload: RoomPayload
	): Promise<{ created: boolean; room: Room }> {
		const rooms = this.roomsByBuilding.get(buildingId) ?? [];
		const index = rooms.findIndex((room) => room.id === roomId);
		const room: Room = { id: roomId, ...payload };
		if (index === -1) {
			this.roomsByBuilding.set(buildingId, [...rooms, room]);
			return { created: true, room: { ...room } };
		}

		const nextRooms = rooms.map((existingRoom, existingIndex) =>
			existingIndex === index ? room : { ...existingRoom }
		);
		this.roomsByBuilding.set(buildingId, nextRooms);
		return { created: false, room: { ...room } };
	}

	public async deleteRoom(buildingId: string, roomId: string): Promise<Room | null> {
		const rooms = this.roomsByBuilding.get(buildingId) ?? [];
		const room = rooms.find((candidate) => candidate.id === roomId);
		if (!room) return null;

		this.roomsByBuilding.set(
			buildingId,
			rooms.filter((candidate) => candidate.id !== roomId).map((candidate) => ({ ...candidate }))
		);
		return { ...room };
	}

	public async upsertBuilding(id: string, payload: BuildingPayload): Promise<UpsertBuildingResult> {
		const created = !this.buildings.has(id);
		const building: Building = { id, ...payload };
		this.buildings.set(id, building);
		if (!this.roomsByBuilding.has(id)) {
			this.roomsByBuilding.set(id, []);
		}
		return { created, building: { ...building } };
	}

	public async deleteBuilding(id: string): Promise<(Building & { deletedRooms: number }) | null> {
		const building = this.buildings.get(id);
		if (!building) return null;

		const deletedRooms = this.roomsByBuilding.get(id)?.length ?? 0;
		this.buildings.delete(id);
		this.roomsByBuilding.delete(id);

		return { ...building, deletedRooms };
	}

	public async getAllBuildings(): Promise<Building[]> {
		return [...this.buildings.values()].map((building) => ({ ...building }));
	}

	public async getAllRoomsByBuilding(): Promise<StoredRoomsByBuilding> {
		const out: StoredRoomsByBuilding = {};
		for (const [buildingId, rooms] of this.roomsByBuilding.entries()) {
			out[buildingId] = rooms.map((room) => ({ ...room }));
		}
		return out;
	}

	public async replaceAllBuildingsAndRooms(
		buildings: Building[],
		roomsByBuilding: StoredRoomsByBuilding
	): Promise<void> {
		this.buildings.clear();
		this.roomsByBuilding.clear();

		for (const building of buildings) {
			this.buildings.set(building.id, { ...building });
		}

		for (const [buildingId, rooms] of Object.entries(roomsByBuilding)) {
			this.roomsByBuilding.set(
				buildingId,
				rooms.map((room) => ({ ...room }))
			);
		}
	}
}
