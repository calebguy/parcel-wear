export function ParcelDetails({
  tokenId,
  location,
}: {
  tokenId: number;
  location?: string | null;
}) {
  return (
    <div className="viewer-details">
      <div className="viewer-caption moment-heading">
        <h1 className="parcel-selector">
          <a
            href={`https://terraformexplorer.xyz/tokens/${tokenId}`}
            target="_blank"
            rel="noopener noreferrer"
            title="View on Terraform Explorer (opens in a new tab)"
          >
            Parcel #{tokenId}
          </a>
        </h1>
        {location ? (
          <span className="parcel-location" title={location}>
            {location.replace(/^level\b/i, 'lvl')}
          </span>
        ) : null}
      </div>
    </div>
  );
}
