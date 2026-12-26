import { Shell } from "@/components/shell";
import { pageData } from "@/lib/server";
import { readTeam } from "@/lib/store-data";
import { AddPerson, DeviceList, PersonRow, SetUpDevice } from "./controls";

export default async function Team() {
  const { me, data: { people, devices } } = await pageData(readTeam, "admin");
  return (
    <Shell me={me} current="/team">
      <h1>Team</h1>
      <ul className="list">
        {people.map((p) => <PersonRow key={p.id} person={p} isMe={p.id === me.staffId} />)}
      </ul>
      <AddPerson />
      <DeviceList devices={devices} />
      <SetUpDevice />
    </Shell>
  );
}
