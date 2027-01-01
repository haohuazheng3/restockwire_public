import Image from "next/image";

/** Always paired with the product name. All photos are small, local catalog JPEGs. */
export function ProductThumb({ id, small = false }: { id: string; small?: boolean }) {
  return (
    <span className={"grid shrink-0 place-items-center overflow-hidden rounded-lg bg-white p-1 ring-1 ring-black/5 " +
      (small ? "size-10" : "size-12 sm:size-14")}>
      <Image
        alt=""
        src={"/img/pokemon/" + id + ".jpg"}
        unoptimized
        width={64}
        height={64}
        className="size-full object-contain"
      />
    </span>
  );
}
