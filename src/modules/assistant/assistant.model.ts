/** Shared types for the AI assistant module (no collection of its own). */

export interface SafeListing {
  id: string;
  title: string;
  price: number;
  condition: string;
  location: string;
  category: string;
}

export interface AssistantReply {
  reply: string;
  listingIds: string[];
  listings: SafeListing[];
}
