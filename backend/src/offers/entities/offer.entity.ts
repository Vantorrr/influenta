import { Entity, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, PrimaryGeneratedColumn } from 'typeorm';
import { Advertiser } from '@/advertisers/entities/advertiser.entity';
import { User } from '@/users/entities/user.entity';

export enum OfferStatus {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  REJECTED = 'rejected',
  EXPIRED = 'expired',
}

@Entity('offers')
export class Offer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Advertiser, { eager: true })
  @JoinColumn({ name: 'advertiserId' })
  advertiser: Advertiser;

  @Column()
  advertiserId: string;

  @ManyToOne(() => User, { eager: true })
  @JoinColumn({ name: 'bloggerId' })
  blogger: User;

  @Column()
  bloggerId: string;

  @Column({ type: 'text', nullable: true })
  message?: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  proposedBudget: number;

  @Column({ type: 'enum', enum: OfferStatus, default: OfferStatus.PENDING })
  status: OfferStatus;

  @Column({ nullable: true })
  projectTitle?: string;

  @Column({ nullable: true })
  projectDescription?: string;

  @Column({ nullable: true })
  format?: string; // post, story, live, etc.

  @Column({ nullable: true })
  deadline?: Date;

  @Column({ default: false })
  useSafeDeal: boolean;

  @Column({ nullable: true })
  rejectionReason?: string;

  /** approved | pending | rejected. Старые строки считаются approved. */
  @Column({ type: 'varchar', length: 32, default: 'approved' })
  moderationStatus: string;

  @Column({ type: 'text', nullable: true })
  moderationReason?: string;

  @Column({ type: 'text', nullable: true })
  moderationHits?: string;

  @Column({ nullable: true })
  acceptedAt?: Date;

  @Column({ nullable: true })
  rejectedAt?: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}









